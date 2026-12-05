package main

import (
	"context"
	"flag"
	"io/fs"
	"log"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/config"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/server"
)

func main() {
	cfg := config.DefaultLocalConfig()

	var (
		host      = flag.String("host", cfg.Host, "listen host (127.0.0.1 for local, 0.0.0.0 for remote)")
		port      = flag.Int("port", cfg.Port, "listen port (0 = auto-select in 18475-18479)")
		dataDir   = flag.String("data", cfg.DataDir, "data directory for SQLite DB and asset blobs")
		mode      = flag.String("mode", string(cfg.Mode), "run mode: local or remote")
		staticDir = flag.String("static", "", "optional directory containing built studio frontend dist")
		token     = flag.String("token", "", "comma-separated static API bearer tokens (remote mode)")
	)
	flag.Parse()

	cfg.Host = *host
	cfg.Port = *port
	cfg.DataDir = *dataDir
	if strings.EqualFold(*mode, "remote") {
		cfg.Mode = config.ModeRemote
	} else {
		cfg.Mode = config.ModeLocal
	}
	if strings.TrimSpace(*token) != "" {
		for _, part := range strings.Split(*token, ",") {
			if t := strings.TrimSpace(part); t != "" {
				cfg.StaticTokens = append(cfg.StaticTokens, t)
			}
		}
	}

	var staticFS fs.FS
	if strings.TrimSpace(*staticDir) != "" {
		staticFS = os.DirFS(*staticDir)
	}

	srv, err := server.New(server.Options{
		Config:   cfg,
		StaticFS: staticFS,
	})
	if err != nil {
		log.Fatalf("failed to start studio server: %v", err)
	}

	if cfg.Mode == config.ModeRemote && len(cfg.StaticTokens) == 0 {
		tokens, _ := srv.Store().ListTokens()
		if len(tokens) == 0 {
			plain, rec, err := srv.Store().CreateToken("Bootstrap Admin Token", "full")
			if err == nil {
				log.Printf("================================================================")
				log.Printf("Created initial remote API token (%s): %s", rec.ID, plain)
				log.Printf("Save this token now; it will not be shown again.")
				log.Printf("================================================================")
			}
		}
	}

	log.Printf("ChatGPT Export Studio (%s) listening on %s (data: %s)", cfg.Mode, srv.BaseURL(), cfg.DataDir)

	go func() {
		if err := srv.Serve(); err != nil {
			log.Printf("http server error: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Close(ctx); err != nil {
		log.Printf("shutdown error: %v", err)
	}
}
