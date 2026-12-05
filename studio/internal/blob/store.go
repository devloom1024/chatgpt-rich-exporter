package blob

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
)

var validHashRE = regexp.MustCompile(`^[a-f0-9]{64}$`)

var (
	ErrInvalidHash  = errors.New("invalid sha256 asset hash")
	ErrHashMismatch = errors.New("asset content does not match declared sha256 hash")
	ErrNotFound     = errors.New("asset blob not found")
)

type Store struct {
	root string
}

func NewStore(root string) (*Store, error) {
	if err := os.MkdirAll(root, 0o755); err != nil {
		return nil, fmt.Errorf("create blob root %s: %w", root, err)
	}
	return &Store{root: root}, nil
}

func IsValidHash(hash string) bool {
	return validHashRE.MatchString(hash)
}

func (s *Store) pathFor(hash string) (string, error) {
	if !IsValidHash(hash) {
		return "", ErrInvalidHash
	}
	return filepath.Join(s.root, hash[:2], hash), nil
}

func (s *Store) Has(hash string) bool {
	p, err := s.pathFor(hash)
	if err != nil {
		return false
	}
	info, err := os.Stat(p)
	return err == nil && !info.IsDir()
}

// Put writes content atomically and verifies its SHA-256 hash.
// If expectedHash is empty, it computes and returns the SHA-256 hash.
func (s *Store) Put(expectedHash string, r io.Reader, maxBytes int64) (string, int64, error) {
	if expectedHash != "" && !IsValidHash(expectedHash) {
		return "", 0, ErrInvalidHash
	}

	tmp, err := os.CreateTemp(s.root, "upload-*")
	if err != nil {
		return "", 0, fmt.Errorf("create temp blob: %w", err)
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		_ = tmp.Close()
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	hasher := sha256.New()
	var reader io.Reader = r
	if maxBytes > 0 {
		reader = io.LimitReader(r, maxBytes+1)
	}
	n, err := io.Copy(io.MultiWriter(tmp, hasher), reader)
	if err != nil {
		return "", 0, fmt.Errorf("write temp blob: %w", err)
	}
	if maxBytes > 0 && n > maxBytes {
		return "", 0, fmt.Errorf("asset exceeds max size of %d bytes", maxBytes)
	}
	if err := tmp.Close(); err != nil {
		return "", 0, err
	}

	actualHash := hex.EncodeToString(hasher.Sum(nil))
	if expectedHash != "" && actualHash != expectedHash {
		return "", 0, ErrHashMismatch
	}

	destPath, err := s.pathFor(actualHash)
	if err != nil {
		return "", 0, err
	}
	if err := os.MkdirAll(filepath.Dir(destPath), 0o755); err != nil {
		return "", 0, err
	}
	// If already exists, deduplicate by removing temp file cleanly.
	if _, err := os.Stat(destPath); err == nil {
		return actualHash, n, nil
	}
	if err := os.Rename(tmpPath, destPath); err != nil {
		return "", 0, fmt.Errorf("commit blob %s: %w", actualHash, err)
	}
	cleanup = false
	return actualHash, n, nil
}

func (s *Store) Open(hash string) (*os.File, int64, error) {
	p, err := s.pathFor(hash)
	if err != nil {
		return nil, 0, err
	}
	f, err := os.Open(p)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, 0, ErrNotFound
		}
		return nil, 0, err
	}
	info, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return nil, 0, err
	}
	return f, info.Size(), nil
}

func (s *Store) Delete(hash string) error {
	p, err := s.pathFor(hash)
	if err != nil {
		return err
	}
	if err := os.Remove(p); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}
