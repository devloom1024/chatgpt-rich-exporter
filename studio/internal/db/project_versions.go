package db

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"strings"

	"github.com/devloom1024/refolio/studio/internal/blob"
)

type ProjectVersion struct {
	VersionNo             int             `json:"versionNo"`
	CreatedAt             string          `json:"createdAt"`
	Label                 string          `json:"label,omitempty"`
	RestoredFromVersionNo *int            `json:"restoredFromVersionNo,omitempty"`
	Project               json.RawMessage `json:"project,omitempty"`
}

func checkDraftRevision(tx *sql.Tx, id string, expected *int) error {
	if expected == nil {
		return nil
	}
	var revision int
	err := tx.QueryRow("SELECT draft_revision FROM projects WHERE id = ?", id).Scan(&revision)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if revision != *expected {
		return ErrProjectConflict
	}
	return nil
}

func syncAssetReferences(tx *sql.Tx, table, ownerColumn, id string, raw json.RawMessage, source bool) error {
	type assetReference struct {
		Hash string `json:"assetHash"`
		Path string `json:"localPath"`
	}
	var doc struct {
		Assets   []assetReference
		Document struct{ Assets []assetReference }
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		return err
	}
	assets := doc.Assets
	if source {
		assets = doc.Document.Assets
		if assets == nil {
			assets = doc.Assets
		}
	}
	if _, err := tx.Exec("DELETE FROM "+table+" WHERE "+ownerColumn+" = ?", id); err != nil {
		return err
	}
	for _, asset := range assets {
		if asset.Hash == "" {
			continue
		}
		if !blob.IsValidHash(asset.Hash) {
			return fmt.Errorf("invalid asset hash %q", asset.Hash)
		}
		key := strings.TrimPrefix(asset.Path, "./")
		if key == "" {
			key = asset.Hash
		}
		query := "INSERT INTO " + table + "(" + ownerColumn + ", asset_key, asset_hash) VALUES (?, ?, ?)"
		if _, err := tx.Exec(query, id, key, asset.Hash); err != nil {
			return fmt.Errorf("reference asset %s: %w", asset.Hash, err)
		}
	}
	return nil
}

func insertProjectVersion(tx *sql.Tx, id string, project json.RawMessage, label string, restoredFrom *int) (ProjectVersion, error) {
	version := ProjectVersion{CreatedAt: nowISO(), Label: label, RestoredFromVersionNo: restoredFrom, Project: project}
	err := tx.QueryRow("UPDATE projects SET last_version_no = last_version_no + 1 WHERE id = ? RETURNING last_version_no", id).Scan(&version.VersionNo)
	if err != nil {
		return ProjectVersion{}, err
	}
	_, err = tx.Exec(`INSERT INTO project_versions(project_id, version_no, payload_json, created_at, label, restored_from_version_no)
		VALUES (?, ?, ?, ?, ?, ?)`, id, version.VersionNo, string(project), version.CreatedAt, label, restoredFrom)
	if err != nil {
		return ProjectVersion{}, err
	}
	_, err = tx.Exec(`INSERT INTO project_version_assets(project_id, version_no, asset_key, asset_hash)
		SELECT project_id, ?, asset_key, asset_hash FROM project_assets WHERE project_id = ?`, version.VersionNo, id)
	return version, err
}

func (s *Store) ListProjectVersions(id string) ([]ProjectVersion, error) {
	rows, err := s.db.Query(`SELECT version_no, created_at, label, restored_from_version_no
		FROM project_versions WHERE project_id = ? ORDER BY version_no DESC`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ProjectVersion{}
	for rows.Next() {
		var version ProjectVersion
		if err := rows.Scan(&version.VersionNo, &version.CreatedAt, &version.Label, &version.RestoredFromVersionNo); err != nil {
			return nil, err
		}
		out = append(out, version)
	}
	return out, rows.Err()
}

func (s *Store) GetProjectVersion(id string, number int) (ProjectVersion, error) {
	v := ProjectVersion{VersionNo: number}
	var raw string
	err := s.db.QueryRow(`SELECT payload_json, created_at, label, restored_from_version_no
		FROM project_versions WHERE project_id = ? AND version_no = ?`, id, number).
		Scan(&raw, &v.CreatedAt, &v.Label, &v.RestoredFromVersionNo)
	if errors.Is(err, sql.ErrNoRows) {
		return ProjectVersion{}, ErrNotFound
	}
	v.Project = json.RawMessage(raw)
	return v, err
}

func (s *Store) CreateProjectVersion(id, label string, expected *int) (ProjectVersion, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return ProjectVersion{}, err
	}
	defer tx.Rollback()
	if err := checkDraftRevision(tx, id, expected); err != nil {
		return ProjectVersion{}, err
	}
	var draft string
	if err := tx.QueryRow("SELECT payload_json FROM projects WHERE id = ?", id).Scan(&draft); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ProjectVersion{}, ErrNotFound
		}
		return ProjectVersion{}, err
	}
	v, err := insertProjectVersion(tx, id, json.RawMessage(draft), label, nil)
	if err != nil {
		return ProjectVersion{}, err
	}
	return v, tx.Commit()
}

func projectContentsMatch(current, saved string) bool {
	var a, b map[string]any
	if json.Unmarshal([]byte(current), &a) != nil || json.Unmarshal([]byte(saved), &b) != nil {
		return false
	}
	for _, key := range []string{"updatedAt", "publishStatus"} {
		delete(a, key)
		delete(b, key)
	}
	return reflect.DeepEqual(a, b)
}

func (s *Store) RestoreProjectVersion(id string, number int, expected *int) (ProjectVersion, int, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return ProjectVersion{}, 0, err
	}
	defer tx.Rollback()
	if err := checkDraftRevision(tx, id, expected); err != nil {
		return ProjectVersion{}, 0, err
	}
	var draft, latest, target string
	err = tx.QueryRow(`SELECT p.payload_json, latest.payload_json, target.payload_json
		FROM projects p JOIN project_versions latest ON latest.project_id = p.id AND latest.version_no = p.last_version_no
		JOIN project_versions target ON target.project_id = p.id AND target.version_no = ? WHERE p.id = ?`, number, id).
		Scan(&draft, &latest, &target)
	if errors.Is(err, sql.ErrNoRows) {
		return ProjectVersion{}, 0, ErrNotFound
	}
	if err != nil {
		return ProjectVersion{}, 0, err
	}
	if !projectContentsMatch(draft, latest) {
		if _, err := insertProjectVersion(tx, id, json.RawMessage(draft), "恢复前的草稿", nil); err != nil {
			return ProjectVersion{}, 0, err
		}
	}
	var doc, current map[string]json.RawMessage
	if err := json.Unmarshal([]byte(target), &doc); err != nil {
		return ProjectVersion{}, 0, err
	}
	if err := json.Unmarshal([]byte(draft), &current); err != nil {
		return ProjectVersion{}, 0, err
	}
	now := nowISO()
	doc["updatedAt"], _ = json.Marshal(now)
	if status := current["publishStatus"]; status != nil {
		doc["publishStatus"] = status
	} else {
		delete(doc, "publishStatus")
	}
	payload, err := json.Marshal(doc)
	if err != nil {
		return ProjectVersion{}, 0, err
	}
	var env projectEnvelope
	if err := json.Unmarshal(payload, &env); err != nil {
		return ProjectVersion{}, 0, err
	}
	var revision int
	err = tx.QueryRow(`UPDATE projects SET title = ?, description = ?, payload_json = ?, updated_at = ?,
		draft_revision = draft_revision + 1 WHERE id = ? RETURNING draft_revision`,
		env.Title, env.Description, string(payload), now, id).Scan(&revision)
	if err != nil {
		return ProjectVersion{}, 0, err
	}
	if _, err := tx.Exec("DELETE FROM project_assets WHERE project_id = ?", id); err != nil {
		return ProjectVersion{}, 0, err
	}
	if _, err := tx.Exec(`INSERT INTO project_assets(project_id, asset_key, asset_hash)
		SELECT project_id, asset_key, asset_hash FROM project_version_assets WHERE project_id = ? AND version_no = ?`, id, number); err != nil {
		return ProjectVersion{}, 0, err
	}
	v, err := insertProjectVersion(tx, id, payload, "", &number)
	if err != nil {
		return ProjectVersion{}, 0, err
	}
	return v, revision, tx.Commit()
}
