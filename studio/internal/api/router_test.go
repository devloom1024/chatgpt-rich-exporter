package api_test

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/api"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/blob"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/config"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/db"
	"github.com/devloom1024/chatgpt-rich-exporter/studio/internal/exportzip"
)

func newTestHandler(t *testing.T, mode config.Mode) (*api.Handler, *db.Store, *blob.Store) {
	t.Helper()
	tmp := t.TempDir()
	store, err := db.Open(filepath.Join(tmp, "studio.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = store.Close() })

	blobs, err := blob.NewStore(filepath.Join(tmp, "blobs"))
	if err != nil {
		t.Fatalf("open blobs: %v", err)
	}

	cfg := config.Config{
		Mode:              mode,
		Host:              "127.0.0.1",
		Port:              18475,
		DataDir:           tmp,
		Version:           "0.2.0-test",
		LocalSessionToken: "cgs_local_test_token",
	}
	if mode == config.ModeRemote {
		cfg.LocalSessionToken = ""
		cfg.StaticTokens = []string{"remote-secret-token"}
	}

	h, err := api.NewHandler(cfg, store, blobs, 18475, nil)
	if err != nil {
		t.Fatalf("new handler: %v", err)
	}
	return h, store, blobs
}

func doReq(t *testing.T, h http.Handler, method, path string, body []byte, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var r io.Reader
	if body != nil {
		r = bytes.NewReader(body)
	}
	req := httptest.NewRequest(method, path, r)
	req.Host = "127.0.0.1:18475"
	req.RemoteAddr = "127.0.0.1:54321"
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestHealthAndSecurityGuards(t *testing.T) {
	h, _, _ := newTestHandler(t, config.ModeLocal)

	// 1. Public health check
	rec := doReq(t, h, http.MethodGet, "/api/health", nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for health, got %d", rec.Code)
	}
	var health map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &health); err != nil {
		t.Fatalf("decode health: %v", err)
	}
	if health["app"] != config.AppID || health["instanceId"] == "" {
		t.Fatalf("unexpected health payload: %+v", health)
	}

	// 2. Evil origin rejected
	rec = doReq(t, h, http.MethodGet, "/api/health", nil, map[string]string{
		"Origin": "https://evil.example",
	})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for evil origin, got %d", rec.Code)
	}

	// 3. DNS rebinding Host rejected
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	req.Host = "evil.example:18475"
	req.RemoteAddr = "127.0.0.1:54321"
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for DNS rebinding host, got %d", rec.Code)
	}

	// 4. Protected endpoint rejects missing token
	rec = doReq(t, h, http.MethodGet, "/api/snapshot", nil, nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", rec.Code)
	}

	// 5. Chrome extension cannot bootstrap local session token without pairing
	rec = doReq(t, h, http.MethodGet, "/api/session/local", nil, map[string]string{
		"Origin": "chrome-extension://abcdefghijklmnop",
	})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for extension local-session bootstrap, got %d", rec.Code)
	}
}

func TestPairingSourcesAssetsFTSAndZipExport(t *testing.T) {
	h, _, _ := newTestHandler(t, config.ModeLocal)
	extOrigin := "chrome-extension://testextensionid"

	// 1. Local UI obtains local session token
	rec := doReq(t, h, http.MethodGet, "/api/session/local", nil, map[string]string{
		"Origin": "http://127.0.0.1:4175",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("local session failed: %d %s", rec.Code, rec.Body.String())
	}
	var sessionResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &sessionResp)
	if sessionResp.Token == "" {
		t.Fatalf("missing local session token")
	}
	localAuth := map[string]string{"Authorization": "Bearer " + sessionResp.Token}

	// 2. Extension requests pairing
	rec = doReq(t, h, http.MethodPost, "/api/pair/request", []byte(`{"clientName":"Chrome SidePanel"}`), map[string]string{
		"Origin":       extOrigin,
		"Content-Type": "application/json",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("pair request failed: %d %s", rec.Code, rec.Body.String())
	}
	var pairReq struct {
		RequestID string `json:"requestId"`
		Code      string `json:"code"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &pairReq)
	if pairReq.RequestID == "" || len(pairReq.Code) != 6 {
		t.Fatalf("invalid pair request response: %+v", pairReq)
	}

	// 3. Studio UI sees pending request and approves it
	rec = doReq(t, h, http.MethodGet, "/api/pair/pending", nil, localAuth)
	if rec.Code != http.StatusOK || !bytes.Contains(rec.Body.Bytes(), []byte(pairReq.RequestID)) {
		t.Fatalf("expected pending request %s, got %d %s", pairReq.RequestID, rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPost, "/api/pair/approve/"+pairReq.RequestID, nil, localAuth)
	if rec.Code != http.StatusOK {
		t.Fatalf("approve failed: %d %s", rec.Code, rec.Body.String())
	}

	// 4. Extension polls status and receives one-time bearer token
	rec = doReq(t, h, http.MethodGet, "/api/pair/status/"+pairReq.RequestID, nil, map[string]string{"Origin": extOrigin})
	if rec.Code != http.StatusOK {
		t.Fatalf("poll failed: %d", rec.Code)
	}
	var statusResp struct {
		Status string `json:"status"`
		Token  string `json:"token"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &statusResp)
	if statusResp.Status != "approved" || statusResp.Token == "" {
		t.Fatalf("expected approved token, got %+v", statusResp)
	}

	// Second poll must not return plaintext token again
	rec2 := doReq(t, h, http.MethodGet, "/api/pair/status/"+pairReq.RequestID, nil, map[string]string{"Origin": extOrigin})
	var statusResp2 struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(rec2.Body.Bytes(), &statusResp2)
	if statusResp2.Token != "" {
		t.Fatalf("expected one-time token to be cleared on second poll")
	}

	extAuth := map[string]string{
		"Origin":        extOrigin,
		"Authorization": "Bearer " + statusResp.Token,
	}

	// 4.5 Dedicated auth verification probe
	rec = doReq(t, h, http.MethodGet, "/api/auth/verify", nil, map[string]string{"Origin": extOrigin})
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unauthenticated /api/auth/verify, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodGet, "/api/auth/verify", nil, extAuth)
	if rec.Code != http.StatusOK || !bytes.Contains(rec.Body.Bytes(), []byte(`"ok":true`)) {
		t.Fatalf("expected 200 ok for authenticated /api/auth/verify, got %d %s", rec.Code, rec.Body.String())
	}

	// 5. Two-phase deduplicated asset upload
	imgBytes := []byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4}
	sum := sha256.Sum256(imgBytes)
	imgHash := hex.EncodeToString(sum[:])

	checkBody, _ := json.Marshal(map[string]any{"hashes": []string{imgHash}})
	rec = doReq(t, h, http.MethodPost, "/api/sources/check-assets", checkBody, extAuth)
	if rec.Code != http.StatusOK || !bytes.Contains(rec.Body.Bytes(), []byte(imgHash)) {
		t.Fatalf("expected missing hash %s, got %d %s", imgHash, rec.Code, rec.Body.String())
	}

	putHeaders := map[string]string{
		"Origin":        extOrigin,
		"Authorization": "Bearer " + statusResp.Token,
		"Content-Type":  "image/png",
		"X-Asset-Kind":  "image",
	}
	rec = doReq(t, h, http.MethodPut, "/api/assets/"+imgHash, imgBytes, putHeaders)
	if rec.Code != http.StatusOK {
		t.Fatalf("put asset failed: %d %s", rec.Code, rec.Body.String())
	}

	// Check again: missing should be empty
	rec = doReq(t, h, http.MethodPost, "/api/sources/check-assets", checkBody, extAuth)
	var checkResp struct {
		Missing []string `json:"missing"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &checkResp)
	if len(checkResp.Missing) != 0 {
		t.Fatalf("expected 0 missing after upload, got %v", checkResp.Missing)
	}

	// Fetch asset via GET
	rec = doReq(t, h, http.MethodGet, "/api/assets/"+imgHash, nil, nil)
	if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), imgBytes) || rec.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("get asset mismatch: code=%d mime=%s len=%d", rec.Code, rec.Header().Get("Content-Type"), rec.Body.Len())
	}

	// 6. Push source conversation & search with FTS5
	sourcePayload := map[string]any{
		"sources": []any{
			map[string]any{
				"id":         "conv-semiconductor",
				"importedAt": "2026-12-05T10:00:00Z",
				"document": map[string]any{
					"id":        "conv-semiconductor",
					"title":     "Semiconductor Physics Lesson",
					"sourceUrl": "https://chatgpt.com/c/semi-1",
					"source":    "api-json",
					"messages": []any{
						map[string]any{
							"id":    "m1",
							"role":  "assistant",
							"label": "ChatGPT",
							"order": 0,
							"blocks": []any{
								map[string]any{"type": "markdown", "value": "Silicon bandgap and PN junction tutorial"},
							},
						},
					},
					"assets": []any{
						map[string]any{
							"id":        "img-1",
							"kind":      "image",
							"mime":      "image/png",
							"localPath": "assets/images/img-1.png",
							"assetHash": imgHash,
							"status":    "downloaded",
						},
					},
					"metadata": map[string]any{"messageCount": 1},
				},
			},
		},
	}
	srcBytes, _ := json.Marshal(sourcePayload)
	rec = doReq(t, h, http.MethodPost, "/api/sources", srcBytes, extAuth)
	if rec.Code != http.StatusOK {
		t.Fatalf("upsert sources failed: %d %s", rec.Code, rec.Body.String())
	}

	rec = doReq(t, h, http.MethodGet, "/api/sources?q=bandgap", nil, localAuth)
	if rec.Code != http.StatusOK || !bytes.Contains(rec.Body.Bytes(), []byte("conv-semiconductor")) {
		t.Fatalf("fts search failed: %d %s", rec.Code, rec.Body.String())
	}

	// 7. Project CRUD & Snapshot
	projectJSON := []byte(`{"schemaVersion":3,"id":"proj-1","title":"Physics Studio Project","createdAt":"2026-12-05T10:00:00Z","updatedAt":"2026-12-05T10:01:00Z","sections":[]}`)
	rec = doReq(t, h, http.MethodPut, "/api/projects/proj-1", projectJSON, localAuth)
	if rec.Code != http.StatusOK {
		t.Fatalf("upsert project failed: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(t, h, http.MethodPut, "/api/state/last-active-project", []byte(`{"projectId":"proj-1"}`), localAuth)
	if rec.Code != http.StatusOK {
		t.Fatalf("set last active project failed: %d", rec.Code)
	}

	rec = doReq(t, h, http.MethodGet, "/api/snapshot", nil, localAuth)
	if rec.Code != http.StatusOK {
		t.Fatalf("snapshot failed: %d %s", rec.Code, rec.Body.String())
	}
	var snap struct {
		Sources             []json.RawMessage `json:"sources"`
		Projects            []json.RawMessage `json:"projects"`
		LastActiveProjectID string            `json:"lastActiveProjectId"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &snap)
	if len(snap.Sources) != 1 || len(snap.Projects) != 1 || snap.LastActiveProjectID != "proj-1" {
		t.Fatalf("unexpected snapshot: sources=%d projects=%d last=%q", len(snap.Sources), len(snap.Projects), snap.LastActiveProjectID)
	}

	// 8. Pure-backend streaming ZIP export (text files + disk blob refs)
	zipReq := exportzip.PackRequest{
		Filename: "physics-book.zip",
		Files: []exportzip.FileEntry{
			{Path: "index.md", Content: "# Physics Book\n![diagram](./assets/images/img-1.png)\n"},
		},
		AssetRefs: []exportzip.AssetRef{
			{Path: "assets/images/img-1.png", AssetHash: imgHash},
		},
	}
	zipReqBytes, _ := json.Marshal(zipReq)
	rec = doReq(t, h, http.MethodPost, "/api/export/zip", zipReqBytes, localAuth)
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/zip" {
		t.Fatalf("export zip failed: %d %s", rec.Code, rec.Body.String())
	}
	zr, err := zip.NewReader(bytes.NewReader(rec.Body.Bytes()), int64(rec.Body.Len()))
	if err != nil {
		t.Fatalf("invalid zip returned: %v", err)
	}
	files := make(map[string][]byte)
	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatalf("open zip entry %s: %v", f.Name, err)
		}
		b, _ := io.ReadAll(rc)
		_ = rc.Close()
		files[f.Name] = b
	}
	if string(files["index.md"]) != "# Physics Book\n![diagram](./assets/images/img-1.png)\n" {
		t.Fatalf("unexpected index.md content: %q", string(files["index.md"]))
	}
	if !bytes.Equal(files["assets/images/img-1.png"], imgBytes) {
		t.Fatalf("unexpected binary image content in zip")
	}
}

func TestRemoteModeAuthAndIsolation(t *testing.T) {
	h, _, _ := newTestHandler(t, config.ModeRemote)

	// 1. Local session bootstrap & local pairing must be disabled in remote mode
	rec := doReq(t, h, http.MethodGet, "/api/session/local", nil, nil)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for /api/session/local in remote mode, got %d", rec.Code)
	}
	rec = doReq(t, h, http.MethodPost, "/api/pair/request", []byte(`{"clientName":"Ext"}`), nil)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for /api/pair/request in remote mode, got %d", rec.Code)
	}

	// 2. Upload asset with configured static token
	imgBytes := []byte("remote-image-bytes")
	sum := sha256.Sum256(imgBytes)
	imgHash := hex.EncodeToString(sum[:])

	auth := map[string]string{
		"Authorization": "Bearer remote-secret-token",
		"Content-Type":  "image/png",
	}
	rec = doReq(t, h, http.MethodPut, "/api/assets/"+imgHash, imgBytes, auth)
	if rec.Code != http.StatusOK {
		t.Fatalf("remote put asset failed: %d %s", rec.Code, rec.Body.String())
	}

	// 3. Asset download without token must be rejected in remote mode
	rec = doReq(t, h, http.MethodGet, "/api/assets/"+imgHash, nil, nil)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for unauthenticated remote asset GET, got %d", rec.Code)
	}

	// 4. Asset download with query token succeeds for <img> tags
	rec = doReq(t, h, http.MethodGet, "/api/assets/"+imgHash+"?token=remote-secret-token", nil, nil)
	if rec.Code != http.StatusOK || !bytes.Equal(rec.Body.Bytes(), imgBytes) {
		t.Fatalf("remote asset GET with query token failed: %d", rec.Code)
	}
}

