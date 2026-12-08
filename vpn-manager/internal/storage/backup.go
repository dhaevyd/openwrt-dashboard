package storage

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Backup writes a consistent snapshot of the database using SQLite's
// VACUUM INTO (safe while the database is live) and prunes old snapshots.
func (s *Store) Backup(ctx context.Context, keep int) (string, error) {
	if keep <= 0 {
		keep = 7
	}
	dir := filepath.Join(s.dir, "backups")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return "", fmt.Errorf("create backups dir: %w", err)
	}

	name := fmt.Sprintf("vpn-%s.db", time.Now().UTC().Format("20060102T150405.000000000Z"))
	target := filepath.Join(dir, name)

	if strings.ContainsAny(target, "'\"") {
		return "", fmt.Errorf("backup path contains a quote: %s", target)
	}
	if _, err := s.db.ExecContext(ctx, "VACUUM INTO '"+target+"'"); err != nil {
		return "", fmt.Errorf("vacuum into %s: %w", target, err)
	}
	if err := os.Chmod(target, 0o640); err != nil {
		return "", fmt.Errorf("chmod backup: %w", err)
	}
	if err := prune(dir, keep); err != nil {
		return target, err
	}
	return target, nil
}

// prune keeps the newest keep snapshots and deletes the rest.
func prune(dir string, keep int) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	var names []string
	for _, e := range entries {
		if e.IsDir() || !strings.HasPrefix(e.Name(), "vpn-") || !strings.HasSuffix(e.Name(), ".db") {
			continue
		}
		names = append(names, e.Name())
	}
	if len(names) <= keep {
		return nil
	}
	// names are timestamp-sorted by construction
	sort.Strings(names)
	for _, n := range names[:len(names)-keep] {
		if err := os.Remove(filepath.Join(dir, n)); err != nil {
			return fmt.Errorf("prune %s: %w", n, err)
		}
	}
	return nil
}
