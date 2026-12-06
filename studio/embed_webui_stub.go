//go:build !embed_webui

package studio

import (
	"io/fs"
	"os"
	"path/filepath"
)

// FrontendFS falls back to frontend/dist on disk when built without -tags embed_webui.
func FrontendFS() fs.FS {
	candidates := []string{
		filepath.Join("frontend", "dist"),
		filepath.Join("studio", "frontend", "dist"),
	}
	for _, dir := range candidates {
		if info, err := os.Stat(filepath.Join(dir, "index.html")); err == nil && !info.IsDir() {
			return os.DirFS(dir)
		}
	}
	return nil
}
