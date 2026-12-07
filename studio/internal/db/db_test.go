package db

import (
	"database/sql"
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestUpsertSourcesStoresProvider(t *testing.T) {
	dir := t.TempDir()
	store, err := Open(filepath.Join(dir, "studio.db"))
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer store.Close()

	payloads := []json.RawMessage{
		json.RawMessage(`{"id":"src-gpt","importedAt":"2026-01-01T00:00:00Z","document":{"id":"src-gpt","title":"ChatGPT 会话","sourceUrl":"https://chatgpt.com/c/1","source":"api-json","messages":[]}}`),
		json.RawMessage(`{"id":"src-cc","importedAt":"2026-01-02T00:00:00Z","document":{"id":"src-cc","title":"Claude Code 记录","sourceUrl":"file:///project","provider":"claude-code","source":"api-json","messages":[]}}`),
		json.RawMessage(`{"id":"src-web","importedAt":"2026-01-03T00:00:00Z","document":{"id":"src-web","title":"网页文章","sourceUrl":"https://example.com/post","source":"dom","messages":[]}}`),
	}
	if _, err := store.UpsertSources(payloads); err != nil {
		t.Fatalf("UpsertSources failed: %v", err)
	}

	assertProvider := func(id, want string) {
		t.Helper()
		var got string
		if err := store.db.QueryRow(`SELECT provider FROM sources WHERE id = ?`, id).Scan(&got); err != nil {
			t.Fatalf("query provider for %s: %v", id, err)
		}
		if got != want {
			t.Fatalf("source %s provider = %q, want %q", id, got, want)
		}
	}

	assertProvider("src-gpt", "chatgpt")
	assertProvider("src-cc", "claude-code")
	assertProvider("src-web", "web")
}

func TestMigrateAddsProviderColumnToLegacyDB(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "legacy.db")

	rawDB, err := sql.Open("sqlite", "file:"+dbPath)
	if err != nil {
		t.Fatalf("open raw sqlite: %v", err)
	}
	_, err = rawDB.Exec(`CREATE TABLE sources (
		id TEXT PRIMARY KEY,
		title TEXT NOT NULL DEFAULT '',
		source_url TEXT NOT NULL DEFAULT '',
		parse_source TEXT NOT NULL DEFAULT '',
		message_count INTEGER NOT NULL DEFAULT 0,
		imported_at TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		payload_json TEXT NOT NULL
	);`)
	if err != nil {
		t.Fatalf("create legacy table: %v", err)
	}
	_ = rawDB.Close()

	store, err := Open(dbPath)
	if err != nil {
		t.Fatalf("Open migrated db failed: %v", err)
	}
	defer store.Close()

	if _, err := store.UpsertSources([]json.RawMessage{
		json.RawMessage(`{"id":"src-1","document":{"id":"src-1","title":"T","provider":"claude-code","messages":[]}}`),
	}); err != nil {
		t.Fatalf("UpsertSources after migration failed: %v", err)
	}

	var provider string
	if err := store.db.QueryRow(`SELECT provider FROM sources WHERE id = 'src-1'`).Scan(&provider); err != nil {
		t.Fatalf("query migrated provider: %v", err)
	}
	if provider != "claude-code" {
		t.Fatalf("provider = %q, want claude-code", provider)
	}
}
