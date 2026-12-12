package api

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/devloom1024/refolio/studio/internal/blob"
	"github.com/devloom1024/refolio/studio/internal/config"
	"github.com/devloom1024/refolio/studio/internal/db"
	"github.com/devloom1024/refolio/studio/internal/exportzip"
	"github.com/devloom1024/refolio/studio/internal/sitepublish"
)

const maxAssetUploadBytes = 50 << 20 // 50 MiB per asset

type Handler struct {
	assetMaintenance sync.RWMutex
	cfg              config.Config
	instanceID       string
	port             int
	store            *db.Store
	blobs            *blob.Store
	pairs            *PairManager
	mux              *http.ServeMux
	onChanged        func(kind string)
	publishedDir     string
}

func NewHandler(cfg config.Config, store *db.Store, blobs *blob.Store, port int, onPairRequest func(PairRequest)) (*Handler, error) {
	instanceID, err := store.GetOrCreateInstanceID()
	if err != nil {
		return nil, err
	}
	publishedDir := ""
	if cfg.DataDir != "" {
		publishedDir = filepath.Join(cfg.DataDir, "published")
	}
	h := &Handler{
		cfg:          cfg,
		instanceID:   instanceID,
		port:         port,
		store:        store,
		blobs:        blobs,
		pairs:        NewPairManager(5*time.Minute, onPairRequest),
		mux:          http.NewServeMux(),
		publishedDir: publishedDir,
	}
	h.registerRoutes()
	return h, nil
}

func (h *Handler) SetPort(port int) {
	h.port = port
}

func (h *Handler) SetOnChanged(fn func(kind string)) {
	h.onChanged = fn
}

func (h *Handler) Pairs() *PairManager {
	return h.pairs
}

func (h *Handler) ApprovePair(id string) (PairRequest, error) {
	// Look up pending request to get client name before creating token.
	pending := h.pairs.ListPending()
	clientName := "Chrome Extension"
	for _, p := range pending {
		if p.ID == id {
			clientName = p.ClientName
			break
		}
	}
	plainToken, _, err := h.store.CreateToken(clientName, "full")
	if err != nil {
		return PairRequest{}, err
	}
	req, err := h.pairs.Approve(id, plainToken)
	if err != nil {
		return PairRequest{}, err
	}
	return req, nil
}

func (h *Handler) RejectPair(id string) (PairRequest, error) {
	return h.pairs.Reject(id)
}

func (h *Handler) registerRoutes() {
	// Public health check for local discovery & remote connection testing
	h.mux.HandleFunc("GET /api/health", h.handleHealth)
	// Dedicated auth verification probe (decoupled from domain resource routes)
	h.mux.HandleFunc("GET /api/auth/verify", h.requireAuth(h.handleAuthVerify))

	// Local-only session bootstrap (never available in remote mode or to chrome-extension://)
	h.mux.HandleFunc("GET /api/session/local", h.handleLocalSession)

	// Local pairing endpoints (initiated by Chrome extension on 127.0.0.1)
	h.mux.HandleFunc("POST /api/pair/request", h.handlePairRequest)
	h.mux.HandleFunc("GET /api/pair/status/{id}", h.handlePairStatus)
	h.mux.HandleFunc("GET /api/pair/pending", h.requireAuth(h.handlePairPending))
	h.mux.HandleFunc("POST /api/pair/approve/{id}", h.requireAuth(h.handlePairApprove))
	h.mux.HandleFunc("POST /api/pair/reject/{id}", h.requireAuth(h.handlePairReject))

	// Tokens management
	h.mux.HandleFunc("GET /api/tokens", h.requireAuth(h.handleListTokens))
	h.mux.HandleFunc("POST /api/tokens", h.requireAuth(h.handleCreateToken))
	h.mux.HandleFunc("DELETE /api/tokens/{id}", h.requireAuth(h.handleRevokeToken))

	// Core studio data APIs
	h.mux.HandleFunc("GET /api/snapshot", h.requireAuth(h.handleGetSnapshot))
	h.mux.HandleFunc("GET /api/sources", h.requireAuth(h.handleListSources))
	h.mux.HandleFunc("POST /api/sources/check-assets", h.requireAuth(h.handleCheckAssets))
	h.mux.HandleFunc("POST /api/sources", h.requireAuth(h.handleUpsertSources))
	h.mux.HandleFunc("DELETE /api/sources/{id}", h.requireAuth(h.handleDeleteSource))

	// Binary blob endpoints
	h.mux.HandleFunc("PUT /api/assets/{hash}", h.requireAuth(h.handlePutAsset))
	h.mux.HandleFunc("GET /api/assets/{hash}", h.handleGetAsset)
	h.mux.HandleFunc("POST /api/assets/prune", h.requireAuth(h.handlePruneAssets))

	// Projects CRUD & state
	h.mux.HandleFunc("GET /api/projects", h.requireAuth(h.handleListProjects))
	h.mux.HandleFunc("PUT /api/projects/{id}", h.requireAuth(h.handleUpsertProject))
	h.mux.HandleFunc("DELETE /api/projects/{id}", h.requireAuth(h.handleDeleteProject))
	h.mux.HandleFunc("GET /api/projects/{id}/versions", h.requireAuth(h.handleListProjectVersions))
	h.mux.HandleFunc("GET /api/projects/{id}/versions/{version}", h.requireAuth(h.handleGetProjectVersion))
	h.mux.HandleFunc("POST /api/projects/{id}/versions", h.requireAuth(h.handleCreateProjectVersion))
	h.mux.HandleFunc("POST /api/projects/{id}/versions/{version}/restore", h.requireAuth(h.handleRestoreProjectVersion))
	h.mux.HandleFunc("PUT /api/state/last-active-project", h.requireAuth(h.handleSetLastActiveProject))

	// Pure backend streaming ZIP packager (zero rendering logic)
	h.mux.HandleFunc("POST /api/export/zip", h.requireAuth(h.handleExportZip))

	// Static reader site configuration & atomic publish
	h.mux.HandleFunc("GET /api/site/config", h.requireAuth(h.handleGetSiteConfig))
	h.mux.HandleFunc("PUT /api/site/config", h.requireAuth(h.handleSetSiteConfig))
	h.mux.HandleFunc("GET /api/site/status", h.requireAuth(h.handleGetSiteStatus))
	h.mux.HandleFunc("POST /api/site/publish", h.requireAuth(h.handlePublishSite))
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// 1. Prevent DNS rebinding in local/desktop mode by checking Host header.
	if h.cfg.Mode != config.ModeRemote && !isAllowedLocalHost(r.Host) {
		writeJSONError(w, http.StatusForbidden, "FORBIDDEN_HOST", "host not allowed")
		return
	}

	// 2. Origin & CORS check.
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin != "" {
		if !h.isAllowedOrigin(origin, r.Host) {
			writeJSONError(w, http.StatusForbidden, "FORBIDDEN_ORIGIN", "origin not allowed")
			return
		}
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, If-Match, X-Asset-Mime, X-Asset-Kind, X-Asset-Source-Url")
		w.Header().Set("Access-Control-Max-Age", "600")
	}

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	h.mux.ServeHTTP(w, r)
}

func isAllowedLocalHost(hostHeader string) bool {
	if hostHeader == "" {
		return true
	}
	host := hostHeader
	if h, _, err := net.SplitHostPort(hostHeader); err == nil {
		host = h
	}
	host = strings.ToLower(strings.Trim(host, "[]"))
	return host == "127.0.0.1" || host == "localhost" || host == "::1" || host == "wails.localhost"
}

func isLocalUIOrigin(origin string, reqHost string) bool {
	u, err := url.Parse(origin)
	if err != nil {
		return false
	}
	scheme := strings.ToLower(u.Scheme)
	host := strings.ToLower(u.Hostname())
	if scheme == "wails" && host == "wails.localhost" {
		return true
	}
	if (scheme == "http" || scheme == "https") && (host == "127.0.0.1" || host == "localhost" || host == "wails.localhost") {
		return true
	}
	if reqHost != "" && strings.EqualFold(u.Host, reqHost) {
		return true
	}
	return false
}

func (h *Handler) isAllowedOrigin(origin string, reqHost string) bool {
	if strings.HasPrefix(origin, "chrome-extension://") || strings.HasPrefix(origin, "moz-extension://") {
		return true
	}
	if h.cfg.Mode != config.ModeRemote && isLocalUIOrigin(origin, reqHost) {
		return true
	}
	if reqHost != "" {
		if u, err := url.Parse(origin); err == nil && strings.EqualFold(u.Host, reqHost) {
			return true
		}
	}
	for _, allowed := range h.cfg.AllowedOrigins {
		if allowed == "*" || strings.EqualFold(allowed, origin) {
			return true
		}
	}
	return false
}

func isLoopbackRemote(remoteAddr string) bool {
	if remoteAddr == "" {
		return true
	}
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		host = remoteAddr
	}
	ip := net.ParseIP(strings.Trim(host, "[]"))
	if ip == nil {
		return host == "localhost"
	}
	return ip.IsLoopback()
}

func extractBearer(r *http.Request) string {
	auth := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(auth) > 7 && strings.EqualFold(auth[:7], "Bearer ") {
		return strings.TrimSpace(auth[7:])
	}
	return ""
}

func (h *Handler) validateToken(token string) bool {
	if token == "" {
		return false
	}
	if h.cfg.LocalSessionToken != "" && subtle.ConstantTimeCompare([]byte(token), []byte(h.cfg.LocalSessionToken)) == 1 {
		return true
	}
	for _, st := range h.cfg.StaticTokens {
		if subtle.ConstantTimeCompare([]byte(token), []byte(st)) == 1 {
			return true
		}
	}
	ok, err := h.store.ValidateToken(token)
	return err == nil && ok
}

func (h *Handler) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token := extractBearer(r)
		if !h.validateToken(token) {
			writeJSONError(w, http.StatusUnauthorized, "UNAUTHORIZED", "valid bearer token required")
			return
		}
		next(w, r)
	}
}

// ---------- Handlers ----------

func (h *Handler) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"app":          config.AppID,
		"version":      h.cfg.Version,
		"instanceId":   h.instanceID,
		"mode":         string(h.cfg.Mode),
		"port":         h.port,
		"requiresAuth": true,
	})
}

func (h *Handler) handleAuthVerify(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":         true,
		"app":        config.AppID,
		"version":    h.cfg.Version,
		"instanceId": h.instanceID,
		"mode":       string(h.cfg.Mode),
	})
}

func (h *Handler) handleLocalSession(w http.ResponseWriter, r *http.Request) {
	if h.cfg.Mode == config.ModeRemote || h.cfg.LocalSessionToken == "" {
		writeJSONError(w, http.StatusNotFound, "NOT_AVAILABLE", "local session bootstrap disabled in remote mode")
		return
	}
	if !isLoopbackRemote(r.RemoteAddr) {
		writeJSONError(w, http.StatusForbidden, "FORBIDDEN", "loopback required")
		return
	}
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if strings.HasPrefix(origin, "chrome-extension://") || strings.HasPrefix(origin, "moz-extension://") {
		writeJSONError(w, http.StatusForbidden, "EXTENSION_MUST_PAIR", "browser extensions must pair to obtain an API token")
		return
	}
	if origin != "" && !isLocalUIOrigin(origin, r.Host) {
		writeJSONError(w, http.StatusForbidden, "FORBIDDEN_ORIGIN", "origin not allowed for local session")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token":      h.cfg.LocalSessionToken,
		"instanceId": h.instanceID,
		"mode":       string(h.cfg.Mode),
	})
}

func (h *Handler) handlePairRequest(w http.ResponseWriter, r *http.Request) {
	if h.cfg.Mode == config.ModeRemote {
		writeJSONError(w, http.StatusForbidden, "REMOTE_PAIR_DISABLED", "use configured API token for remote Studio")
		return
	}
	if !isLoopbackRemote(r.RemoteAddr) {
		writeJSONError(w, http.StatusForbidden, "FORBIDDEN", "pairing is only allowed from localhost")
		return
	}
	var body struct {
		ClientName string `json:"clientName"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body)
	req := h.pairs.Create(body.ClientName, r.Header.Get("Origin"))
	writeJSON(w, http.StatusCreated, map[string]any{
		"requestId":  req.ID,
		"code":       req.Code,
		"status":     req.Status,
		"expiresAt":  req.ExpiresAt.Format(time.RFC3339),
		"instanceId": h.instanceID,
	})
}

func (h *Handler) handlePairStatus(w http.ResponseWriter, r *http.Request) {
	if h.cfg.Mode == config.ModeRemote || !isLoopbackRemote(r.RemoteAddr) {
		writeJSONError(w, http.StatusForbidden, "FORBIDDEN", "local pairing unavailable")
		return
	}
	id := r.PathValue("id")
	req, token, ok := h.pairs.Poll(id)
	if !ok {
		writeJSONError(w, http.StatusNotFound, "PAIR_NOT_FOUND", "pair request not found")
		return
	}
	resp := map[string]any{
		"requestId":  req.ID,
		"status":     req.Status,
		"instanceId": h.instanceID,
	}
	if token != "" {
		resp["token"] = token
	}
	writeJSON(w, http.StatusOK, resp)
}

func (h *Handler) handlePairPending(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"requests": h.pairs.ListPending(),
	})
}

func (h *Handler) handlePairApprove(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	req, err := h.ApprovePair(id)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "PAIR_APPROVE_FAILED", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"requestId": req.ID,
		"status":    req.Status,
	})
}

func (h *Handler) handlePairReject(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	req, err := h.RejectPair(id)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "PAIR_REJECT_FAILED", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"requestId": req.ID,
		"status":    req.Status,
	})
}

func (h *Handler) handleListTokens(w http.ResponseWriter, _ *http.Request) {
	tokens, err := h.store.ListTokens()
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tokens": tokens})
}

func (h *Handler) handleCreateToken(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name  string `json:"name"`
		Scope string `json:"scope"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body)
	plain, rec, err := h.store.CreateToken(body.Name, body.Scope)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"token":  plain,
		"record": rec,
	})
}

func (h *Handler) handleRevokeToken(w http.ResponseWriter, r *http.Request) {
	if err := h.store.RevokeToken(r.PathValue("id")); err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) handleGetSnapshot(w http.ResponseWriter, _ *http.Request) {
	sources, err := h.store.ListSources("")
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	projects, revisions, err := h.store.ListProjectDrafts()
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	lastProjectID, err := h.store.GetLastActiveProjectID()
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	var lastProject any = nil
	if lastProjectID != "" {
		lastProject = lastProjectID
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"sources":             sources,
		"projects":            projects,
		"draftRevisions":      revisions,
		"lastActiveProjectId": lastProject,
	})
}

func (h *Handler) handleListSources(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	sources, err := h.store.ListSources(q)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sources": sources})
}

func (h *Handler) handleCheckAssets(w http.ResponseWriter, r *http.Request) {
	h.assetMaintenance.RLock()
	defer h.assetMaintenance.RUnlock()
	var body struct {
		Hashes []string `json:"hashes"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 2<<20)).Decode(&body); err != nil {
		writeJSONError(w, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	missing := make([]string, 0)
	available := make([]string, 0)
	seen := make(map[string]struct{}, len(body.Hashes))
	for _, hash := range body.Hashes {
		hNorm := strings.ToLower(strings.TrimSpace(hash))
		if !blob.IsValidHash(hNorm) {
			continue
		}
		if _, dup := seen[hNorm]; dup {
			continue
		}
		seen[hNorm] = struct{}{}
		if !h.blobs.Has(hNorm) {
			missing = append(missing, hNorm)
		} else {
			available = append(available, hNorm)
		}
	}
	if err := h.store.KeepAssetsAlive(available); err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"missing": missing})
}

func (h *Handler) handlePruneAssets(w http.ResponseWriter, _ *http.Request) {
	h.assetMaintenance.Lock()
	defer h.assetMaintenance.Unlock()
	removed, err := h.store.PruneAssetsBefore(time.Now().Add(-24*time.Hour), h.blobs.Delete)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "CLEANUP_FAILED", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"removed": removed})
}

func (h *Handler) handlePutAsset(w http.ResponseWriter, r *http.Request) {
	h.assetMaintenance.RLock()
	defer h.assetMaintenance.RUnlock()
	hash := strings.ToLower(strings.TrimSpace(r.PathValue("hash")))
	if !blob.IsValidHash(hash) {
		writeJSONError(w, http.StatusBadRequest, "INVALID_HASH", "asset hash must be 64-char hex sha256")
		return
	}
	actualHash, size, err := h.blobs.Put(hash, r.Body, maxAssetUploadBytes)
	if err != nil {
		if errors.Is(err, blob.ErrHashMismatch) {
			writeJSONError(w, http.StatusBadRequest, "HASH_MISMATCH", err.Error())
			return
		}
		writeJSONError(w, http.StatusBadRequest, "ASSET_UPLOAD_FAILED", err.Error())
		return
	}
	mimeType := strings.TrimSpace(r.Header.Get("X-Asset-Mime"))
	if mimeType == "" {
		mimeType = strings.TrimSpace(r.Header.Get("Content-Type"))
	}
	if mimeType == "" {
		mimeType = "application/octet-stream"
	}
	kind := strings.TrimSpace(r.Header.Get("X-Asset-Kind"))
	if kind == "" {
		if strings.Contains(mimeType, "svg") {
			kind = "svg"
		} else {
			kind = "image"
		}
	}
	if err := h.store.UpsertAsset(db.AssetMeta{
		Hash:      actualHash,
		Kind:      kind,
		Mime:      mimeType,
		Size:      size,
		SourceURL: strings.TrimSpace(r.Header.Get("X-Asset-Source-Url")),
	}); err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"hash": actualHash,
		"size": size,
		"url":  "/api/assets/" + actualHash,
	})
}

func (h *Handler) handleGetAsset(w http.ResponseWriter, r *http.Request) {
	h.assetMaintenance.RLock()
	defer h.assetMaintenance.RUnlock()
	// In remote mode, allow Bearer header OR ?token= for <img> tags.
	if h.cfg.Mode == config.ModeRemote {
		token := extractBearer(r)
		if token == "" {
			token = strings.TrimSpace(r.URL.Query().Get("token"))
		}
		if !h.validateToken(token) {
			writeJSONError(w, http.StatusUnauthorized, "UNAUTHORIZED", "valid token required")
			return
		}
	}

	hash := strings.ToLower(strings.TrimSpace(r.PathValue("hash")))
	if !blob.IsValidHash(hash) {
		writeJSONError(w, http.StatusBadRequest, "INVALID_HASH", "invalid asset hash")
		return
	}
	f, size, err := h.blobs.Open(hash)
	if err != nil {
		if errors.Is(err, blob.ErrNotFound) {
			writeJSONError(w, http.StatusNotFound, "ASSET_NOT_FOUND", "asset not found")
			return
		}
		writeJSONError(w, http.StatusInternalServerError, "BLOB_ERROR", err.Error())
		return
	}
	defer f.Close()

	mimeType := "application/octet-stream"
	if meta, err := h.store.GetAsset(hash); err == nil && meta.Mime != "" {
		mimeType = meta.Mime
	}
	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("Content-Length", fmt.Sprintf("%d", size))
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, f)
}

func (h *Handler) handleUpsertSources(w http.ResponseWriter, r *http.Request) {
	h.assetMaintenance.RLock()
	defer h.assetMaintenance.RUnlock()
	var body struct {
		Sources []json.RawMessage `json:"sources"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<20)).Decode(&body); err != nil {
		writeJSONError(w, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	ids, err := h.store.UpsertSources(body.Sources)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "UPSERT_SOURCES_FAILED", err.Error())
		return
	}
	if h.onChanged != nil {
		h.onChanged("sources")
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":    true,
		"count": len(ids),
		"ids":   ids,
	})
}

func (h *Handler) handleDeleteSource(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := h.store.DeleteSource(id); err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	if h.onChanged != nil {
		h.onChanged("sources")
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) handleListProjects(w http.ResponseWriter, _ *http.Request) {
	projects, err := h.store.ListProjects()
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"projects": projects})
}

func (h *Handler) handleUpsertProject(w http.ResponseWriter, r *http.Request) {
	h.assetMaintenance.RLock()
	defer h.assetMaintenance.RUnlock()
	id := r.PathValue("id")
	raw, err := io.ReadAll(io.LimitReader(r.Body, 32<<20))
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "READ_BODY_FAILED", err.Error())
		return
	}
	expected, ok := projectDraftPrecondition(w, r)
	if !ok {
		return
	}
	revision, err := h.store.SaveProjectDraft(id, json.RawMessage(raw), expected)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	if h.onChanged != nil {
		h.onChanged("projects")
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": id, "draftRevision": revision})
}

func (h *Handler) handleDeleteProject(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if err := h.store.DeleteProject(id); err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	if h.onChanged != nil {
		h.onChanged("projects")
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) handleSetLastActiveProject(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ProjectID *string `json:"projectId"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil {
		writeJSONError(w, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	val := ""
	if body.ProjectID != nil {
		val = *body.ProjectID
	}
	if err := h.store.SetLastActiveProjectID(val); err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) handleExportZip(w http.ResponseWriter, r *http.Request) {
	h.assetMaintenance.RLock()
	defer h.assetMaintenance.RUnlock()
	var req exportzip.PackRequest
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<20)).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	filename := strings.TrimSpace(req.Filename)
	if filename == "" {
		filename = "studio-export.zip"
	}
	for _, asset := range req.AssetRefs {
		if !h.blobs.Has(asset.AssetHash) {
			writeJSONError(w, http.StatusUnprocessableEntity, "MISSING_ASSET", "export asset is unavailable")
			return
		}
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
	w.WriteHeader(http.StatusOK)
	_ = exportzip.WriteZip(w, req, h.blobs)
}

func (h *Handler) sitePreviewPath() string {
	if h.cfg.Mode == config.ModeRemote {
		return "/"
	}
	return "/site/"
}

func (h *Handler) handleGetSiteConfig(w http.ResponseWriter, _ *http.Request) {
	raw, err := h.store.GetMeta("site_config")
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	if strings.TrimSpace(raw) == "" {
		writeJSON(w, http.StatusOK, map[string]any{"config": nil})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"config": json.RawMessage(raw)})
}

func (h *Handler) handleSetSiteConfig(w http.ResponseWriter, r *http.Request) {
	const maxSiteConfigBytes = 8 << 20
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxSiteConfigBytes))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeJSONError(w, http.StatusRequestEntityTooLarge, "SITE_CONFIG_TOO_LARGE", "site configuration is too large")
			return
		}
		writeJSONError(w, http.StatusBadRequest, "READ_BODY_FAILED", err.Error())
		return
	}
	var parsed map[string]any
	if err := json.Unmarshal(raw, &parsed); err != nil {
		writeJSONError(w, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	if err := h.store.SetMeta("site_config", string(raw)); err != nil {
		writeJSONError(w, http.StatusInternalServerError, "DB_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "config": json.RawMessage(raw)})
}

func (h *Handler) handleGetSiteStatus(w http.ResponseWriter, _ *http.Request) {
	status := sitepublish.Status(h.publishedDir, h.sitePreviewPath())
	writeJSON(w, http.StatusOK, status)
}

func (h *Handler) handlePublishSite(w http.ResponseWriter, r *http.Request) {
	h.assetMaintenance.RLock()
	defer h.assetMaintenance.RUnlock()
	if h.publishedDir == "" {
		writeJSONError(w, http.StatusInternalServerError, "PUBLISH_DIR_UNCONFIGURED", "published directory is not configured")
		return
	}
	var req sitepublish.PublishRequest
	if err := json.NewDecoder(io.LimitReader(r.Body, 128<<20)).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	written, err := sitepublish.Publish(h.publishedDir, req, h.blobs)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "PUBLISH_FAILED", err.Error())
		return
	}
	status := sitepublish.Status(h.publishedDir, h.sitePreviewPath())
	if status.FileCount == 0 {
		status.FileCount = written
	}
	if h.onChanged != nil {
		h.onChanged("site")
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":     true,
		"status": status,
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeJSONError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{
		"ok":        false,
		"errorCode": code,
		"message":   message,
	})
}
