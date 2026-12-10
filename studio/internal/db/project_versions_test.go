package db

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestProjectVersionsPreserveUnpublishedDraftAndAssets(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "studio.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	a, b := strings.Repeat("a", 64), strings.Repeat("b", 64)
	for _, hash := range []string{a, b} {
		if err := store.UpsertAsset(AssetMeta{Hash: hash}); err != nil {
			t.Fatal(err)
		}
	}
	project := func(title, hash string) json.RawMessage {
		raw, err := json.Marshal(map[string]any{
			"id": "project", "title": title,
			"assets": []map[string]string{{"assetHash": hash, "localPath": "assets/image.png"}},
		})
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	if _, err := store.UpsertSources([]json.RawMessage{json.RawMessage(`{"id":"source","document":{"title":"Source","assets":[{"assetHash":"` + a + `"}]}}`)}); err != nil {
		t.Fatal(err)
	}
	initial := project("Initial", a)
	rev, err := store.SaveProjectDraft("project", initial, nil)
	if err != nil || rev != 1 {
		t.Fatalf("initial draft = revision %d, %v", rev, err)
	}
	next := project("New draft", b)
	stale := 0
	if _, err := store.SaveProjectDraft("project", next, &stale); !errors.Is(err, ErrProjectConflict) {
		t.Fatalf("stale write returned %v", err)
	}
	rev, err = store.SaveProjectDraft("project", next, &rev)
	if err != nil || rev != 2 {
		t.Fatalf("new draft = revision %d, %v", rev, err)
	}
	if err := store.DeleteSource("source"); err != nil {
		t.Fatal(err)
	}

	restored, rev, err := store.RestoreProjectVersion("project", 1, &rev)
	if err != nil || rev != 3 || restored.VersionNo != 3 || restored.RestoredFromVersionNo == nil || *restored.RestoredFromVersionNo != 1 {
		t.Fatalf("restored version = %+v, draft revision %d, %v", restored, rev, err)
	}
	if !strings.Contains(string(restored.Project), a) || strings.Contains(string(restored.Project), b) {
		t.Fatalf("restored wrong attachment: %s", restored.Project)
	}
	v1, err := store.GetProjectVersion("project", 1)
	if err != nil || string(v1.Project) != string(initial) {
		t.Fatalf("initial version changed: %+v, %v", v1, err)
	}
	v2, err := store.GetProjectVersion("project", 2)
	if err != nil || string(v2.Project) != string(next) || v2.Label == "" {
		t.Fatalf("missing pre-restore draft: %+v, %v", v2, err)
	}
	removed, err := store.PruneAssetsBefore(time.Now().Add(time.Hour), func(hash string) error {
		t.Errorf("attempted to remove a referenced blob: %s", hash)
		return nil
	})
	if err != nil || removed != 0 {
		t.Fatalf("removed %d referenced assets: %v", removed, err)
	}
	if err := store.DeleteProject("project"); err != nil {
		t.Fatal(err)
	}
	removed, err = store.PruneAssetsBefore(time.Now().Add(time.Hour), func(string) error { return nil })
	if err != nil || removed != 2 {
		t.Fatalf("removed %d orphan assets: %v", removed, err)
	}
}
