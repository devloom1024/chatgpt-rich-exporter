package server

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/api"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/blob"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/config"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/db"
)

type StudioServer struct {
	cfg      config.Config
	store    *db.Store
	blobs    *blob.Store
	api      *api.Handler
	httpSrv  *http.Server
	listener net.Listener
	port     int
}

type Options struct {
	Config        config.Config
	StaticFS      fs.FS // Optional compiled frontend dist to serve on non-/api paths
	OnPairRequest func(api.PairRequest)
}

func newLocalSessionToken() string {
	buf := make([]byte, 24)
	_, _ = rand.Read(buf)
	return "cgs_local_" + hex.EncodeToString(buf)
}

func New(opts Options) (*StudioServer, error) {
	cfg := opts.Config
	if cfg.DataDir == "" {
		cfg.DataDir = config.DefaultDataDir()
	}
	if cfg.Host == "" {
		cfg.Host = config.DefaultHost
	}
	if cfg.Version == "" {
		cfg.Version = config.DefaultVersion
	}
	if cfg.Mode == "" {
		cfg.Mode = config.ModeLocal
	}
	if cfg.Mode != config.ModeRemote && cfg.LocalSessionToken == "" {
		cfg.LocalSessionToken = newLocalSessionToken()
	}

	dbPath := filepath.Join(cfg.DataDir, "studio.db")
	store, err := db.Open(dbPath)
	if err != nil {
		return nil, err
	}
	blobStore, err := blob.NewStore(filepath.Join(cfg.DataDir, "blobs"))
	if err != nil {
		_ = store.Close()
		return nil, err
	}

	listener, actualPort, err := listenWithFallback(cfg)
	if err != nil {
		_ = store.Close()
		return nil, err
	}

	apiHandler, err := api.NewHandler(cfg, store, blobStore, actualPort, opts.OnPairRequest)
	if err != nil {
		_ = listener.Close()
		_ = store.Close()
		return nil, err
	}

	rootHandler := buildRootHandler(apiHandler, opts.StaticFS)
	httpSrv := &http.Server{
		Handler:           rootHandler,
		ReadHeaderTimeout: 15 * time.Second,
	}

	return &StudioServer{
		cfg:      cfg,
		store:    store,
		blobs:    blobStore,
		api:      apiHandler,
		httpSrv:  httpSrv,
		listener: listener,
		port:     actualPort,
	}, nil
}

func listenWithFallback(cfg config.Config) (net.Listener, int, error) {
	if cfg.Port > 0 && cfg.Mode == config.ModeRemote {
		ln, err := net.Listen("tcp", fmt.Sprintf("%s:%d", cfg.Host, cfg.Port))
		if err != nil {
			return nil, 0, err
		}
		return ln, ln.Addr().(*net.TCPAddr).Port, nil
	}

	// Local/desktop mode: try requested port first, then fallback across [PortFrom, PortTo].
	candidates := make([]int, 0, 8)
	if cfg.Port > 0 {
		candidates = append(candidates, cfg.Port)
	}
	from := cfg.PortFrom
	to := cfg.PortTo
	if from <= 0 {
		from = config.DefaultPortFrom
	}
	if to < from {
		to = config.DefaultPortTo
	}
	for p := from; p <= to; p++ {
		if p != cfg.Port {
			candidates = append(candidates, p)
		}
	}

	var lastErr error
	for _, p := range candidates {
		ln, err := net.Listen("tcp", fmt.Sprintf("%s:%d", cfg.Host, p))
		if err == nil {
			return ln, ln.Addr().(*net.TCPAddr).Port, nil
		}
		lastErr = err
	}

	// Final fallback: ephemeral port when Port == 0
	if cfg.Port == 0 {
		ln, err := net.Listen("tcp", fmt.Sprintf("%s:0", cfg.Host))
		if err == nil {
			return ln, ln.Addr().(*net.TCPAddr).Port, nil
		}
		lastErr = err
	}
	return nil, 0, fmt.Errorf("listen on %s failed: %w", cfg.Host, lastErr)
}

func buildRootHandler(apiHandler *api.Handler, staticFS fs.FS) http.Handler {
	var fileServer http.Handler
	if staticFS != nil {
		fileServer = http.FileServer(http.FS(staticFS))
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") || r.URL.Path == "/api" {
			apiHandler.ServeHTTP(w, r)
			return
		}
		if staticFS == nil {
			http.NotFound(w, r)
			return
		}

		cleanPath := strings.TrimPrefix(r.URL.Path, "/")
		if cleanPath == "" {
			cleanPath = "index.html"
		}
		if f, err := staticFS.Open(cleanPath); err == nil {
			_ = f.Close()
			fileServer.ServeHTTP(w, r)
			return
		}
		// SPA fallback to index.html for client-side routes
		r2 := r.Clone(r.Context())
		r2.URL.Path = "/"
		fileServer.ServeHTTP(w, r2)
	})
}

func (s *StudioServer) Port() int {
	return s.port
}

func (s *StudioServer) BaseURL() string {
	host := s.cfg.Host
	if host == "" || host == "0.0.0.0" {
		host = "127.0.0.1"
	}
	return fmt.Sprintf("http://%s:%d", host, s.port)
}

func (s *StudioServer) API() *api.Handler {
	return s.api
}

func (s *StudioServer) Store() *db.Store {
	return s.store
}

func (s *StudioServer) Blobs() *blob.Store {
	return s.blobs
}

func (s *StudioServer) LocalSessionToken() string {
	return s.cfg.LocalSessionToken
}

func (s *StudioServer) Serve() error {
	err := s.httpSrv.Serve(s.listener)
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func (s *StudioServer) StartBackground() {
	go func() {
		_ = s.Serve()
	}()
}

func (s *StudioServer) Close(ctx context.Context) error {
	var errs []error
	if s.httpSrv != nil {
		if err := s.httpSrv.Shutdown(ctx); err != nil {
			errs = append(errs, err)
		}
	}
	if s.store != nil {
		if err := s.store.Close(); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}
