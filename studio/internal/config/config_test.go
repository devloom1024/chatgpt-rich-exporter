package config

import (
	"path/filepath"
	"testing"
)

func TestDefaultDataDirUsesRefolioHomeAndEnvOverride(t *testing.T) {
	tmpHome := t.TempDir()
	t.Setenv("HOME", tmpHome)
	t.Setenv("USERPROFILE", tmpHome)
	t.Setenv("REFOLIO_DATA_DIR", "")

	wantPrimary := filepath.Join(tmpHome, ".refolio")
	if got := DefaultDataDir(); got != wantPrimary {
		t.Fatalf("default data dir: got %q, want %q", got, wantPrimary)
	}

	t.Setenv("REFOLIO_DATA_DIR", "/tmp/refolio-custom-dir")
	if got := DefaultDataDir(); got != "/tmp/refolio-custom-dir" {
		t.Fatalf("REFOLIO_DATA_DIR override: got %q", got)
	}
}
