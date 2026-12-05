//go:build embed_webui

package studio

import (
	"embed"
	"io/fs"
)

//go:embed all:frontend/dist
var embeddedFrontend embed.FS

// FrontendFS returns the compiled Studio frontend dist filesystem embedded into the binary.
func FrontendFS() fs.FS {
	sub, err := fs.Sub(embeddedFrontend, "frontend/dist")
	if err != nil {
		return nil
	}
	return sub
}
