package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	studio "github.com/devloom1024/chatgpt-rich-exporter/studio"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/api"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/config"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/server"
)

const maxDesktopSaveBytes = 256 << 20 // 256 MiB

func main() {
	cfg := config.DefaultLocalConfig()
	cfg.Mode = config.ModeDesktop

	var (
		port    = flag.Int("port", cfg.Port, "preferred local API port (auto-fallbacks across 18475-18479)")
		dataDir = flag.String("data", cfg.DataDir, "data directory for SQLite DB and asset blobs")
	)
	flag.Parse()

	cfg.Host = config.DefaultHost
	cfg.Port = *port
	cfg.DataDir = *dataDir

	instanceLock, err := config.AcquireInstanceLock(cfg.DataDir)
	if err != nil {
		if errors.Is(err, config.ErrAlreadyRunning) {
			log.Fatalf("另一个 ChatGPT Export Studio 实例正在运行（数据目录：%s）。请直接切换至已运行窗口，或先彻底退出旧实例后再启动。", cfg.DataDir)
		}
		log.Fatalf("failed to acquire studio instance lock: %v", err)
	}
	defer instanceLock.Release()

	frontendFS := studio.FrontendFS()

	var mainWindow *application.WebviewWindow
	var app *application.App

	srv, err := server.New(server.Options{
		Config:   cfg,
		StaticFS: frontendFS,
		OnPairRequest: func(req api.PairRequest) {
			log.Printf("Chrome extension pairing requested: client=%s code=%s", req.ClientName, req.Code)
			if mainWindow != nil {
				mainWindow.Show()
				mainWindow.Focus()
			}
		},
	})
	if err != nil {
		log.Fatalf("failed to start studio backend: %v", err)
	}

	// Start local HTTP server so Chrome extension can auto-discover and push sessions.
	srv.StartBackground()
	log.Printf("ChatGPT Export Studio Desktop API listening on %s (data: %s)", srv.BaseURL(), cfg.DataDir)

	var assetHandler http.Handler
	if frontendFS != nil {
		assetHandler = application.AssetFileServerFS(frontendFS)
	} else {
		assetHandler = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = w.Write([]byte(`<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;padding:32px"><h2>ChatGPT Export Studio</h2><p>未找到前端构建产物（<code>studio/frontend/dist</code>），请先运行 <code>npm run build:studio</code> 或使用 <code>FRONTEND_DEVSERVER_URL=http://127.0.0.1:4175</code> 启动开发模式。</p></body>`))
		})
	}

	app = application.New(application.Options{
		Name:        "ChatGPT Export Studio",
		Description: "Local authoring & conversation studio for ChatGPT Rich Exporter.",
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: false,
		},
		Assets: application.AssetOptions{
			Handler: assetHandler,
			Middleware: func(next http.Handler) http.Handler {
				return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					// Requests arriving through Wails Assets.Middleware come strictly from the
					// in-process desktop WebView (unreachable over TCP), so we trust them directly
					// without requiring token bootstrap or showing any remote connection UI.
					if r.Method == http.MethodPost && r.URL.Path == "/api/desktop/save-file" {
						handleDesktopSaveFile(w, r, app, mainWindow)
						return
					}
					if strings.HasPrefix(r.URL.Path, "/api/") || r.URL.Path == "/api" {
						r2 := r.Clone(r.Context())
						r2.Host = fmt.Sprintf("127.0.0.1:%d", srv.Port())
						r2.RemoteAddr = "127.0.0.1:0"
						r2.Header.Set("Authorization", "Bearer "+srv.LocalSessionToken())
						srv.API().ServeHTTP(w, r2)
						return
					}
					next.ServeHTTP(w, r)
				})
			},
		},
	})

	mainWindow = app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:      "main",
		Title:     "ChatGPT Export Studio",
		Width:     1280,
		Height:    840,
		MinWidth:  960,
		MinHeight: 640,
		URL:       "/",
		Mac: application.MacWindow{
			TitleBar: application.MacTitleBarHiddenInset,
		},
	})

	// Hide window to tray on close so Chrome extension pushes keep working in background.
	var quitting bool
	mainWindow.RegisterHook(events.Common.WindowClosing, func(e *application.WindowEvent) {
		if quitting {
			return
		}
		e.Cancel()
		mainWindow.Hide()
	})

	// System Tray for background availability
	tray := app.SystemTray.New()
	tray.SetLabel("Studio")
	tray.SetTooltip(fmt.Sprintf("ChatGPT Export Studio (%s)", srv.BaseURL()))

	trayMenu := app.NewMenu()
	trayMenu.Add("打开 Studio 工作台").OnClick(func(_ *application.Context) {
		mainWindow.Show()
		mainWindow.Focus()
	})
	trayMenu.Add(fmt.Sprintf("本地接口: 127.0.0.1:%d", srv.Port())).SetEnabled(false)
	trayMenu.AddSeparator()
	trayMenu.Add("退出 Studio").OnClick(func(_ *application.Context) {
		quitting = true
		app.Quit()
	})
	tray.SetMenu(trayMenu)

	app.OnShutdown(func() {
		quitting = true
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := srv.Close(ctx); err != nil {
			log.Printf("studio backend shutdown error: %v", err)
		}
	})

	if err := app.Run(); err != nil {
		log.Fatalf("desktop app exited with error: %v", err)
	}
}

func handleDesktopSaveFile(
	w http.ResponseWriter,
	r *http.Request,
	app *application.App,
	win *application.WebviewWindow,
) {
	filename := filepath.Base(strings.TrimSpace(r.URL.Query().Get("filename")))
	if filename == "" || filename == "." || filename == "/" {
		filename = "studio-export.zip"
	}

	data, err := io.ReadAll(io.LimitReader(r.Body, maxDesktopSaveBytes))
	if err != nil {
		writeDesktopJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
		return
	}

	dialog := app.Dialog.SaveFile().
		SetFilename(filename).
		CanCreateDirectories(true)
	if win != nil {
		dialog.AttachToWindow(win)
	}

	ext := strings.ToLower(filepath.Ext(filename))
	switch ext {
	case ".zip":
		dialog.AddFilter("ZIP Archive (*.zip)", "*.zip")
	case ".md":
		dialog.AddFilter("Markdown (*.md)", "*.md")
	case ".html":
		dialog.AddFilter("HTML (*.html)", "*.html")
	}

	chosenPath, err := dialog.PromptForSingleSelection()
	if err != nil {
		writeDesktopJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	if strings.TrimSpace(chosenPath) == "" {
		writeDesktopJSON(w, http.StatusOK, map[string]any{"ok": true, "saved": false, "cancelled": true})
		return
	}

	if err := os.WriteFile(chosenPath, data, 0o644); err != nil {
		writeDesktopJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	writeDesktopJSON(w, http.StatusOK, map[string]any{"ok": true, "saved": true, "path": chosenPath})
}

func writeDesktopJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
