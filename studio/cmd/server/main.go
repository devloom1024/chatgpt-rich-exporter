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

	studio "github.com/devloom1024/chatgpt-rich-exporter/studio"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/config"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/server"
)

func main() {
	cfg := config.DefaultLocalConfig()
	if envMode := strings.TrimSpace(os.Getenv("STUDIO_MODE")); strings.EqualFold(envMode, "remote") {
		cfg.Mode = config.ModeRemote
	}

	var (
		host      = flag.String("host", cfg.Host, "listen host (127.0.0.1 for local, 0.0.0.0 for remote)")
		port      = flag.Int("port", cfg.Port, "listen port (0 = auto-select in 18475-18479 for local mode)")
		dataDir   = flag.String("data", cfg.DataDir, "data directory for SQLite DB and asset blobs")
		mode      = flag.String("mode", string(cfg.Mode), "run mode: local or remote")
		staticDir = flag.String("static", "", "optional external directory containing studio frontend dist (defaults to embedded UI)")
		token     = flag.String("token", "", "comma-separated static API bearer tokens (or STUDIO_AUTH_TOKEN env)")
		origins   = flag.String("allowed-origins", "", "comma-separated extra allowed CORS origins (or STUDIO_ALLOWED_ORIGINS env)")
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
	if strings.TrimSpace(*origins) != "" {
		for _, part := range strings.Split(*origins, ",") {
			if o := strings.TrimSpace(part); o != "" {
				cfg.AllowedOrigins = append(cfg.AllowedOrigins, o)
			}
		}
	}

	var staticFS fs.FS
	if strings.TrimSpace(*staticDir) != "" {
		staticFS = os.DirFS(*staticDir)
	} else {
		staticFS = studio.FrontendFS()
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

	log.Printf("ChatGPT Export Studio Server (%s) listening on %s (data: %s, webui: %v)", cfg.Mode, srv.BaseURL(), cfg.DataDir, staticFS != nil)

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
