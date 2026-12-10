package db

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

var ErrNotFound = errors.New("record not found")
var ErrProjectConflict = errors.New("project draft changed")

type Store struct {
	db *sql.DB
}

type AssetMeta struct {
	Hash      string `json:"hash"`
	Kind      string `json:"kind"`
	Mime      string `json:"mime"`
	Size      int64  `json:"size"`
	SourceURL string `json:"sourceUrl,omitempty"`
	CreatedAt string `json:"createdAt"`
}

type TokenRecord struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Scope      string `json:"scope"`
	CreatedAt  string `json:"createdAt"`
	LastUsedAt string `json:"lastUsedAt,omitempty"`
}

type SourceRecord struct {
	ID           string          `json:"id"`
	Title        string          `json:"title"`
	SourceURL    string          `json:"sourceUrl"`
	Provider     string          `json:"provider"`
	ParseSource  string          `json:"parseSource"`
	MessageCount int             `json:"messageCount"`
	ImportedAt   string          `json:"importedAt"`
	UpdatedAt    string          `json:"updatedAt"`
	Payload      json.RawMessage `json:"payload"`
}

type ProjectRecord struct {
	ID          string          `json:"id"`
	Title       string          `json:"title"`
	Description string          `json:"description"`
	CreatedAt   string          `json:"createdAt"`
	UpdatedAt   string          `json:"updatedAt"`
	Payload     json.RawMessage `json:"payload"`
}

func Open(dbPath string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("create db dir: %w", err)
	}
	dsn := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)", dbPath)
	sqlDB, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	sqlDB.SetMaxOpenConns(1) // SQLite single-writer safety
	if err := sqlDB.Ping(); err != nil {
		_ = sqlDB.Close()
		return nil, fmt.Errorf("ping sqlite: %w", err)
	}
	s := &Store{db: sqlDB}
	if err := s.migrate(); err != nil {
		_ = sqlDB.Close()
		return nil, fmt.Errorf("migrate sqlite: %w", err)
	}
	return s, nil
}

func (s *Store) Close() error {
	if s == nil || s.db == nil {
		return nil
	}
	return s.db.Close()
}

func (s *Store) migrate() error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS meta (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS api_tokens (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			token_hash TEXT NOT NULL UNIQUE,
			scope TEXT NOT NULL DEFAULT 'full',
			created_at TEXT NOT NULL,
			last_used_at TEXT NOT NULL DEFAULT ''
		);`,
		`CREATE TABLE IF NOT EXISTS assets (
			hash TEXT PRIMARY KEY,
			kind TEXT NOT NULL DEFAULT 'image',
			mime TEXT NOT NULL DEFAULT 'application/octet-stream',
			size INTEGER NOT NULL DEFAULT 0,
			source_url TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			last_seen_at TEXT NOT NULL
		);`,
		`CREATE TABLE IF NOT EXISTS sources (
			id TEXT PRIMARY KEY,
			title TEXT NOT NULL DEFAULT '',
			source_url TEXT NOT NULL DEFAULT '',
			provider TEXT NOT NULL DEFAULT 'chatgpt',
			parse_source TEXT NOT NULL DEFAULT '',
			message_count INTEGER NOT NULL DEFAULT 0,
			imported_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			payload_json TEXT NOT NULL
		);`,
		`CREATE INDEX IF NOT EXISTS idx_sources_imported_at ON sources(imported_at DESC);`,
		`CREATE VIRTUAL TABLE IF NOT EXISTS sources_fts USING fts5(
			source_id UNINDEXED,
			title,
			content
		);`,
		`CREATE TABLE IF NOT EXISTS projects (
			id TEXT PRIMARY KEY,
			title TEXT NOT NULL DEFAULT '',
			description TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL,
			payload_json TEXT NOT NULL,
			draft_revision INTEGER NOT NULL DEFAULT 1,
			last_version_no INTEGER NOT NULL DEFAULT 0
		);`,
		`CREATE INDEX IF NOT EXISTS idx_projects_updated_at ON projects(updated_at DESC);`,
		`CREATE TABLE IF NOT EXISTS project_versions (
			project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
			version_no INTEGER NOT NULL,
			payload_json TEXT NOT NULL,
			created_at TEXT NOT NULL,
			label TEXT NOT NULL DEFAULT '',
			restored_from_version_no INTEGER,
			PRIMARY KEY (project_id, version_no)
		);`,
		`CREATE TABLE IF NOT EXISTS source_assets (
			source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
			asset_key TEXT NOT NULL,
			asset_hash TEXT NOT NULL REFERENCES assets(hash),
			PRIMARY KEY (source_id, asset_key)
		);`,
		`CREATE TABLE IF NOT EXISTS project_assets (
			project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
			asset_key TEXT NOT NULL,
			asset_hash TEXT NOT NULL REFERENCES assets(hash),
			PRIMARY KEY (project_id, asset_key)
		);`,
		`CREATE TABLE IF NOT EXISTS project_version_assets (
			project_id TEXT NOT NULL,
			version_no INTEGER NOT NULL,
			asset_key TEXT NOT NULL,
			asset_hash TEXT NOT NULL REFERENCES assets(hash),
			PRIMARY KEY (project_id, version_no, asset_key),
			FOREIGN KEY (project_id, version_no) REFERENCES project_versions(project_id, version_no) ON DELETE CASCADE
		);`,
		`CREATE INDEX IF NOT EXISTS idx_source_assets_hash ON source_assets(asset_hash);`,
		`CREATE INDEX IF NOT EXISTS idx_project_assets_hash ON project_assets(asset_hash);`,
		`CREATE INDEX IF NOT EXISTS idx_project_version_assets_hash ON project_version_assets(asset_hash);`,
	}
	for _, stmt := range stmts {
		if _, err := s.db.Exec(stmt); err != nil {
			return fmt.Errorf("exec migration: %w", err)
		}
	}
	if err := s.ensureColumn("sources", "provider", "TEXT NOT NULL DEFAULT 'chatgpt'"); err != nil {
		return fmt.Errorf("ensure sources.provider column: %w", err)
	}
	// Ensure instance_id exists
	if _, err := s.GetOrCreateInstanceID(); err != nil {
		return err
	}
	return nil
}

func (s *Store) ensureColumn(table, column, definition string) error {
	rows, err := s.db.Query(fmt.Sprintf(`PRAGMA table_info(%s)`, table))
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var cid int
		var name, colType string
		var notNull, pk int
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &colType, &notNull, &dflt, &pk); err != nil {
			return err
		}
		if strings.EqualFold(name, column) {
			return nil
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	_, err = s.db.Exec(fmt.Sprintf(`ALTER TABLE %s ADD COLUMN %s %s`, table, column, definition))
	return err
}

func nowISO() string {
	return time.Now().UTC().Format(time.RFC3339Nano)
}

func randomHex(nBytes int) (string, error) {
	buf := make([]byte, nBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func (s *Store) GetMeta(key string) (string, error) {
	var value string
	err := s.db.QueryRow(`SELECT value FROM meta WHERE key = ?`, key).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return value, err
}

func (s *Store) SetMeta(key, value string) error {
	if value == "" {
		_, err := s.db.Exec(`DELETE FROM meta WHERE key = ?`, key)
		return err
	}
	_, err := s.db.Exec(
		`INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
		key, value,
	)
	return err
}

func (s *Store) GetOrCreateInstanceID() (string, error) {
	existing, err := s.GetMeta("instance_id")
	if err != nil {
		return "", err
	}
	if existing != "" {
		return existing, nil
	}
	id, err := randomHex(12)
	if err != nil {
		return "", err
	}
	instanceID := "studio-" + id
	if err := s.SetMeta("instance_id", instanceID); err != nil {
		return "", err
	}
	return instanceID, nil
}

func (s *Store) GetLastActiveProjectID() (string, error) {
	return s.GetMeta("last_active_project_id")
}

func (s *Store) SetLastActiveProjectID(id string) error {
	return s.SetMeta("last_active_project_id", strings.TrimSpace(id))
}

// ---------- Tokens ----------

func (s *Store) CreateToken(name, scope string) (plainToken string, rec TokenRecord, err error) {
	if strings.TrimSpace(name) == "" {
		name = "Chrome Extension"
	}
	if strings.TrimSpace(scope) == "" {
		scope = "full"
	}
	idHex, err := randomHex(8)
	if err != nil {
		return "", TokenRecord{}, err
	}
	raw, err := randomHex(32)
	if err != nil {
		return "", TokenRecord{}, err
	}
	plainToken = "rfl_" + raw
	rec = TokenRecord{
		ID:        "tok_" + idHex,
		Name:      name,
		Scope:     scope,
		CreatedAt: nowISO(),
	}
	_, err = s.db.Exec(
		`INSERT INTO api_tokens(id, name, token_hash, scope, created_at, last_used_at) VALUES(?, ?, ?, ?, ?, '')`,
		rec.ID, rec.Name, hashToken(plainToken), rec.Scope, rec.CreatedAt,
	)
	if err != nil {
		return "", TokenRecord{}, err
	}
	return plainToken, rec, nil
}

func (s *Store) ValidateToken(plainToken string) (bool, error) {
	if strings.TrimSpace(plainToken) == "" {
		return false, nil
	}
	var id string
	err := s.db.QueryRow(`SELECT id FROM api_tokens WHERE token_hash = ?`, hashToken(plainToken)).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	_, _ = s.db.Exec(`UPDATE api_tokens SET last_used_at = ? WHERE id = ?`, nowISO(), id)
	return true, nil
}

func (s *Store) ListTokens() ([]TokenRecord, error) {
	rows, err := s.db.Query(`SELECT id, name, scope, created_at, last_used_at FROM api_tokens ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]TokenRecord, 0)
	for rows.Next() {
		var r TokenRecord
		if err := rows.Scan(&r.ID, &r.Name, &r.Scope, &r.CreatedAt, &r.LastUsedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) RevokeToken(id string) error {
	_, err := s.db.Exec(`DELETE FROM api_tokens WHERE id = ?`, id)
	return err
}

// ---------- Assets ----------

func (s *Store) UpsertAsset(meta AssetMeta) error {
	if meta.CreatedAt == "" {
		meta.CreatedAt = nowISO()
	}
	if meta.Kind == "" {
		meta.Kind = "image"
	}
	if meta.Mime == "" {
		meta.Mime = "application/octet-stream"
	}
	_, err := s.db.Exec(
		`INSERT INTO assets(hash, kind, mime, size, source_url, created_at, last_seen_at)
		 VALUES(?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(hash) DO UPDATE SET
		   mime = CASE WHEN excluded.mime != '' THEN excluded.mime ELSE assets.mime END,
		   size = CASE WHEN excluded.size > 0 THEN excluded.size ELSE assets.size END,
		   source_url = CASE WHEN excluded.source_url != '' THEN excluded.source_url ELSE assets.source_url END,
		   last_seen_at = excluded.last_seen_at`,
		meta.Hash, meta.Kind, meta.Mime, meta.Size, meta.SourceURL, meta.CreatedAt, nowISO(),
	)
	return err
}

func (s *Store) GetAsset(hash string) (AssetMeta, error) {
	var m AssetMeta
	err := s.db.QueryRow(
		`SELECT hash, kind, mime, size, source_url, created_at FROM assets WHERE hash = ?`, hash,
	).Scan(&m.Hash, &m.Kind, &m.Mime, &m.Size, &m.SourceURL, &m.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return AssetMeta{}, ErrNotFound
	}
	return m, err
}

// ---------- Sources + FTS5 ----------

type sourceEnvelope struct {
	ID         string `json:"id"`
	ImportedAt string `json:"importedAt"`
	Document   struct {
		ID        string `json:"id"`
		Title     string `json:"title"`
		SourceURL string `json:"sourceUrl"`
		Provider  string `json:"provider"`
		Source    string `json:"source"`
		Messages  []struct {
			Blocks []struct {
				Type  string `json:"type"`
				Value string `json:"value"`
			} `json:"blocks"`
			Interactive *struct {
				FallbackMarkdown string `json:"fallbackMarkdown"`
			} `json:"interactive"`
		} `json:"messages"`
	} `json:"document"`
}

func extractSourceFields(raw json.RawMessage) (id, title, sourceURL, provider, parseSource, importedAt string, msgCount int, plainText string, err error) {
	var env sourceEnvelope
	if err = json.Unmarshal(raw, &env); err != nil {
		return "", "", "", "", "", "", 0, "", fmt.Errorf("invalid source conversation json: %w", err)
	}
	id = strings.TrimSpace(env.ID)
	if id == "" {
		id = strings.TrimSpace(env.Document.ID)
	}
	if id == "" {
		return "", "", "", "", "", "", 0, "", errors.New("source id is required")
	}
	title = env.Document.Title
	sourceURL = env.Document.SourceURL
	provider = strings.TrimSpace(env.Document.Provider)
	if provider == "" {
		if strings.Contains(strings.ToLower(sourceURL), "chatgpt.com") || sourceURL == "" {
			provider = "chatgpt"
		} else {
			provider = "web"
		}
	}
	parseSource = env.Document.Source
	importedAt = env.ImportedAt
	if importedAt == "" {
		importedAt = nowISO()
	}
	msgCount = len(env.Document.Messages)

	var sb strings.Builder
	for _, msg := range env.Document.Messages {
		for _, blk := range msg.Blocks {
			if blk.Value != "" {
				sb.WriteString(blk.Value)
				sb.WriteByte('\n')
			}
		}
		if msg.Interactive != nil && msg.Interactive.FallbackMarkdown != "" {
			sb.WriteString(msg.Interactive.FallbackMarkdown)
			sb.WriteByte('\n')
		}
	}
	plainText = sb.String()
	return id, title, sourceURL, provider, parseSource, importedAt, msgCount, plainText, nil
}

func (s *Store) UpsertSources(payloads []json.RawMessage) ([]string, error) {
	if len(payloads) == 0 {
		return nil, nil
	}
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	updatedIDs := make([]string, 0, len(payloads))
	now := nowISO()

	for _, raw := range payloads {
		id, title, sourceURL, provider, parseSource, importedAt, msgCount, plainText, err := extractSourceFields(raw)
		if err != nil {
			return nil, err
		}
		_, err = tx.Exec(
			`INSERT INTO sources(id, title, source_url, provider, parse_source, message_count, imported_at, updated_at, payload_json)
			 VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT(id) DO UPDATE SET
			   title = excluded.title,
			   source_url = excluded.source_url,
			   provider = excluded.provider,
			   parse_source = excluded.parse_source,
			   message_count = excluded.message_count,
			   imported_at = excluded.imported_at,
			   updated_at = excluded.updated_at,
			   payload_json = excluded.payload_json`,
			id, title, sourceURL, provider, parseSource, msgCount, importedAt, now, string(raw),
		)
		if err != nil {
			return nil, err
		}
		if err := syncAssetReferences(tx, "source_assets", "source_id", id, raw, true); err != nil {
			return nil, err
		}
		if _, err := tx.Exec(`DELETE FROM sources_fts WHERE source_id = ?`, id); err != nil {
			return nil, err
		}
		if _, err := tx.Exec(`INSERT INTO sources_fts(source_id, title, content) VALUES(?, ?, ?)`, id, title, plainText); err != nil {
			return nil, err
		}
		updatedIDs = append(updatedIDs, id)
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return updatedIDs, nil
}

func (s *Store) ListSources(query string) ([]json.RawMessage, error) {
	q := strings.TrimSpace(query)
	var rows *sql.Rows
	var err error

	if q == "" {
		rows, err = s.db.Query(`SELECT payload_json FROM sources ORDER BY imported_at DESC, updated_at DESC`)
	} else {
		// Quote terms safely for FTS5 MATCH; fall back to LIKE on syntax edge cases
		ftsQuery := buildFTSQuery(q)
		rows, err = s.db.Query(
			`SELECT s.payload_json
			 FROM sources s
			 INNER JOIN sources_fts f ON f.source_id = s.id
			 WHERE sources_fts MATCH ?
			 ORDER BY bm25(sources_fts), s.imported_at DESC`,
			ftsQuery,
		)
		if err != nil {
			like := "%" + q + "%"
			rows, err = s.db.Query(
				`SELECT payload_json FROM sources WHERE title LIKE ? OR payload_json LIKE ? ORDER BY imported_at DESC`,
				like, like,
			)
		}
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]json.RawMessage, 0)
	for rows.Next() {
		var payload string
		if err := rows.Scan(&payload); err != nil {
			return nil, err
		}
		out = append(out, json.RawMessage(payload))
	}
	return out, rows.Err()
}

func buildFTSQuery(raw string) string {
	fields := strings.Fields(raw)
	if len(fields) == 0 {
		return ""
	}
	parts := make([]string, 0, len(fields))
	for _, f := range fields {
		escaped := strings.ReplaceAll(f, `"`, `""`)
		parts = append(parts, `"`+escaped+`"`)
	}
	return strings.Join(parts, " AND ")
}

func (s *Store) DeleteSource(id string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.Exec(`DELETE FROM sources WHERE id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM sources_fts WHERE source_id = ?`, id); err != nil {
		return err
	}
	return tx.Commit()
}

// ---------- Projects ----------

type projectEnvelope struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Description string `json:"description"`
	CreatedAt   string `json:"createdAt"`
	UpdatedAt   string `json:"updatedAt"`
}

func (s *Store) SaveProjectDraft(id string, raw json.RawMessage, expectedRevision *int) (int, error) {
	var env projectEnvelope
	if err := json.Unmarshal(raw, &env); err != nil {
		return 0, fmt.Errorf("invalid project json: %w", err)
	}
	projectID := strings.TrimSpace(id)
	if projectID == "" {
		projectID = strings.TrimSpace(env.ID)
	}
	if projectID == "" {
		return 0, errors.New("project id is required")
	}
	if env.ID != "" && env.ID != projectID {
		return 0, errors.New("project id does not match request path")
	}
	createdAt := env.CreatedAt
	if createdAt == "" {
		createdAt = nowISO()
	}
	updatedAt := env.UpdatedAt
	if updatedAt == "" {
		updatedAt = nowISO()
	}
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	if err := checkDraftRevision(tx, projectID, expectedRevision); err != nil {
		return 0, err
	}
	var revision, version int
	err = tx.QueryRow(
		`INSERT INTO projects(id, title, description, created_at, updated_at, payload_json)
		 VALUES(?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   title = excluded.title,
		   description = excluded.description,
		   updated_at = excluded.updated_at,
		   payload_json = excluded.payload_json,
		   draft_revision = projects.draft_revision + 1
		 RETURNING draft_revision, last_version_no`,
		projectID, env.Title, env.Description, createdAt, updatedAt, string(raw),
	).Scan(&revision, &version)
	if err != nil {
		return 0, err
	}
	if err := syncAssetReferences(tx, "project_assets", "project_id", projectID, raw, false); err != nil {
		return 0, err
	}
	if version == 0 {
		if _, err := insertProjectVersion(tx, projectID, raw, "", nil); err != nil {
			return 0, err
		}
	}
	return revision, tx.Commit()
}

func (s *Store) ListProjects() ([]json.RawMessage, error) {
	projects, _, err := s.ListProjectDrafts()
	return projects, err
}

func (s *Store) ListProjectDrafts() ([]json.RawMessage, map[string]int, error) {
	rows, err := s.db.Query("SELECT id, payload_json, draft_revision FROM projects ORDER BY updated_at DESC")
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	out := []json.RawMessage{}
	revisions := map[string]int{}
	for rows.Next() {
		var id, payload string
		var revision int
		if err := rows.Scan(&id, &payload, &revision); err != nil {
			return nil, nil, err
		}
		out = append(out, json.RawMessage(payload))
		revisions[id] = revision
	}
	return out, revisions, rows.Err()
}

func (s *Store) DeleteProject(id string) error {
	_, err := s.db.Exec(`DELETE FROM projects WHERE id = ?`, id)
	return err
}
