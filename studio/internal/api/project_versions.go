package api

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/devloom1024/refolio/studio/internal/db"
)

func projectDraftPrecondition(w http.ResponseWriter, r *http.Request) (*int, bool) {
	header := r.Header.Get("If-Match")
	if header == "" {
		return nil, true
	}
	revision, err := strconv.Atoi(strings.Trim(header, "\""))
	if err != nil || revision < 0 {
		writeJSONError(w, http.StatusBadRequest, "INVALID_REVISION", "invalid project draft revision")
		return nil, false
	}
	return &revision, true
}

func writeProjectError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, db.ErrProjectConflict):
		writeJSONError(w, http.StatusConflict, "PROJECT_CONFLICT", err.Error())
	case errors.Is(err, db.ErrNotFound):
		writeJSONError(w, http.StatusNotFound, "PROJECT_NOT_FOUND", err.Error())
	default:
		writeJSONError(w, http.StatusBadRequest, "PROJECT_OPERATION_FAILED", err.Error())
	}
}

func (h *Handler) handleListProjectVersions(w http.ResponseWriter, r *http.Request) {
	versions, err := h.store.ListProjectVersions(r.PathValue("id"))
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, versions)
}

func (h *Handler) handleGetProjectVersion(w http.ResponseWriter, r *http.Request) {
	number, err := strconv.Atoi(r.PathValue("version"))
	if err != nil || number < 1 {
		writeProjectError(w, db.ErrNotFound)
		return
	}
	version, err := h.store.GetProjectVersion(r.PathValue("id"), number)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, version)
}

func (h *Handler) handleCreateProjectVersion(w http.ResponseWriter, r *http.Request) {
	expected, ok := projectDraftPrecondition(w, r)
	if !ok {
		return
	}
	var body struct{ Label string }
	if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil {
		writeJSONError(w, http.StatusBadRequest, "INVALID_JSON", err.Error())
		return
	}
	version, err := h.store.CreateProjectVersion(r.PathValue("id"), strings.TrimSpace(body.Label), expected)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, version)
}

func (h *Handler) handleRestoreProjectVersion(w http.ResponseWriter, r *http.Request) {
	expected, ok := projectDraftPrecondition(w, r)
	if !ok {
		return
	}
	number, err := strconv.Atoi(r.PathValue("version"))
	if err != nil || number < 1 {
		writeProjectError(w, db.ErrNotFound)
		return
	}
	version, revision, err := h.store.RestoreProjectVersion(r.PathValue("id"), number, expected)
	if err != nil {
		writeProjectError(w, err)
		return
	}
	if h.onChanged != nil {
		h.onChanged("projects")
	}
	writeJSON(w, http.StatusCreated, map[string]any{"version": version, "draftRevision": revision})
}
