package config

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	AppID           = "chatgpt-export-studio"
	DefaultVersion  = "0.2.0"
	DefaultHost     = "127.0.0.1"
	DefaultPortFrom = 18475
	DefaultPortTo   = 18479
)

type Mode string

const (
	ModeLocal   Mode = "local"
	ModeDesktop Mode = "desktop"
	ModeRemote  Mode = "remote"
)

type Config struct {
	Mode           Mode
	Host           string
	Port           int // 0 means auto-select within [PortFrom, PortTo]
	PortFrom       int
	PortTo         int
	DataDir        string
	Version        string
	StaticTokens   []string
	AllowedOrigins []string
	// AutoApproveLocalTokens allows the local desktop/web frontend served from the same Studio
	// process to authenticate via a per-process local session token.
	LocalSessionToken string
}

func DefaultDataDir() string {
	if env := strings.TrimSpace(os.Getenv("STUDIO_DATA_DIR")); env != "" {
		return env
	}
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return filepath.Join(".", "data")
	}
	return filepath.Join(home, ".chatgpt-export-studio")
}

func DefaultLocalConfig() Config {
	port := DefaultPortFrom
	if raw := strings.TrimSpace(os.Getenv("STUDIO_PORT")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 0 {
			port = parsed
		}
	}
	host := DefaultHost
	if env := strings.TrimSpace(os.Getenv("STUDIO_HOST")); env != "" {
		host = env
	}
	var tokens []string
	if env := strings.TrimSpace(os.Getenv("STUDIO_AUTH_TOKEN")); env != "" {
		for _, part := range strings.Split(env, ",") {
			if t := strings.TrimSpace(part); t != "" {
				tokens = append(tokens, t)
			}
		}
	}
	var allowed []string
	if env := strings.TrimSpace(os.Getenv("STUDIO_ALLOWED_ORIGINS")); env != "" {
		for _, part := range strings.Split(env, ",") {
			if o := strings.TrimSpace(part); o != "" {
				allowed = append(allowed, o)
			}
		}
	}
	return Config{
		Mode:           ModeLocal,
		Host:           host,
		Port:           port,
		PortFrom:       DefaultPortFrom,
		PortTo:         DefaultPortTo,
		DataDir:        DefaultDataDir(),
		Version:        DefaultVersion,
		StaticTokens:   tokens,
		AllowedOrigins: allowed,
	}
}
