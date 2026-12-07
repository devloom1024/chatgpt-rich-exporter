package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"github.com/devloom1024/refolio/studio/internal/config"
)

func TestDualEndRoutingLocalAndRemote(t *testing.T) {
	staticFS := fstest.MapFS{
		"index.html": {Data: []byte("<html><body>ADMIN STUDIO</body></html>")},
	}

	t.Run("local mode serves admin at / and published site at /site/", func(t *testing.T) {
		tmp := t.TempDir()
		srv, err := New(Options{
			Config: config.Config{
				Mode:    config.ModeLocal,
				Host:    "127.0.0.1",
				Port:    0,
				DataDir: tmp,
			},
			StaticFS: staticFS,
		})
		if err != nil {
			t.Fatalf("New local server: %v", err)
		}
		defer srv.Close(t.Context())

		// Admin at /
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.Host = "127.0.0.1"
		rec := httptest.NewRecorder()
		srv.httpSrv.Handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK || !bytes.Contains(rec.Body.Bytes(), []byte("ADMIN STUDIO")) {
			t.Fatalf("expected admin at /, got %d %s", rec.Code, rec.Body.String())
		}

		// Publish via API
		pubBody, _ := json.Marshal(map[string]any{
			"files": []map[string]string{
				{"path": "index.html", "content": "<html><body>PUBLIC READER SITE</body></html>"},
				{"path": "site-manifest.json", "content": `{"title":"Demo","theme":"minimal","publishedAt":"2026-02-01T00:00:00Z","projects":[{"pageCount":1}]}`},
			},
		})
		pubReq := httptest.NewRequest(http.MethodPost, "/api/site/publish", bytes.NewReader(pubBody))
		pubReq.Host = "127.0.0.1"
		pubReq.Header.Set("Authorization", "Bearer "+srv.LocalSessionToken())
		pubRec := httptest.NewRecorder()
		srv.httpSrv.Handler.ServeHTTP(pubRec, pubReq)
		if pubRec.Code != http.StatusOK {
			t.Fatalf("publish failed: %d %s", pubRec.Code, pubRec.Body.String())
		}

		// Reader site at /site/
		siteReq := httptest.NewRequest(http.MethodGet, "/site/", nil)
		siteReq.Host = "127.0.0.1"
		siteRec := httptest.NewRecorder()
		srv.httpSrv.Handler.ServeHTTP(siteRec, siteReq)
		if siteRec.Code != http.StatusOK || !bytes.Contains(siteRec.Body.Bytes(), []byte("PUBLIC READER SITE")) {
			t.Fatalf("expected published site at /site/, got %d %s", siteRec.Code, siteRec.Body.String())
		}
	})

	t.Run("remote mode serves public reader at / and admin SPA at /admin/", func(t *testing.T) {
		tmp := t.TempDir()
		srv, err := New(Options{
			Config: config.Config{
				Mode:         config.ModeRemote,
				Host:         "127.0.0.1",
				Port:         0,
				DataDir:      tmp,
				StaticTokens: []string{"secret-remote-tok"},
			},
			StaticFS: staticFS,
		})
		if err != nil {
			t.Fatalf("New remote server: %v", err)
		}
		defer srv.Close(t.Context())

		// Publish via API with bearer token
		pubBody, _ := json.Marshal(map[string]any{
			"files": []map[string]string{
				{"path": "index.html", "content": "<html><body>REMOTE BLOG HOME</body></html>"},
			},
		})
		pubReq := httptest.NewRequest(http.MethodPost, "/api/site/publish", bytes.NewReader(pubBody))
		pubReq.Header.Set("Authorization", "Bearer secret-remote-tok")
		pubRec := httptest.NewRecorder()
		srv.httpSrv.Handler.ServeHTTP(pubRec, pubReq)
		if pubRec.Code != http.StatusOK {
			t.Fatalf("remote publish failed: %d %s", pubRec.Code, pubRec.Body.String())
		}

		// Public reader at / (NO auth header required!)
		homeReq := httptest.NewRequest(http.MethodGet, "/", nil)
		homeRec := httptest.NewRecorder()
		srv.httpSrv.Handler.ServeHTTP(homeRec, homeReq)
		if homeRec.Code != http.StatusOK || !bytes.Contains(homeRec.Body.Bytes(), []byte("REMOTE BLOG HOME")) {
			t.Fatalf("expected public reader at /, got %d %s", homeRec.Code, homeRec.Body.String())
		}

		// Admin SPA at /admin/
		adminReq := httptest.NewRequest(http.MethodGet, "/admin/", nil)
		adminRec := httptest.NewRecorder()
		srv.httpSrv.Handler.ServeHTTP(adminRec, adminReq)
		if adminRec.Code != http.StatusOK || !bytes.Contains(adminRec.Body.Bytes(), []byte("ADMIN STUDIO")) {
			t.Fatalf("expected admin at /admin/, got %d %s", adminRec.Code, adminRec.Body.String())
		}
	})
}
