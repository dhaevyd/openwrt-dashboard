// Package storage owns the SQLite database on the USB drive.
package storage

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "github.com/mattn/go-sqlite3"

	"github.com/dhaevyd/vpn-manager/internal/config"
)

// Store is the persistent state handle.
type Store struct {
	db   *sql.DB
	path string
	dir  string
}

// Open waits for the USB filesystem, then opens and migrates the database.
// A missing mount is fatal by design: we never create a fresh empty database
// because the drive is absent.
func Open(ctx context.Context, cfg config.Storage, log *slog.Logger) (*Store, error) {
	if cfg.RequireMount {
		if err := waitForMount(ctx, cfg.DataDir, time.Duration(cfg.MountTimeoutSeconds)*time.Second, log); err != nil {
			return nil, err
		}
	}

	dir := cfg.DataDir
	if err := os.MkdirAll(filepath.Join(dir, "database"), 0o750); err != nil {
		return nil, fmt.Errorf("create database dir: %w", err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "logs"), 0o750); err != nil {
		return nil, fmt.Errorf("create logs dir: %w", err)
	}

	dbPath := filepath.Join(dir, "database", "vpn.db")
	dsn := dbPath + "?_journal_mode=WAL&_busy_timeout=5000&_foreign_keys=on&_synchronous=FULL"
	db, err := sql.Open("sqlite3", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite %s: %w", dbPath, err)
	}
	db.SetMaxOpenConns(1) // SQLite: single writer, avoids SQLITE_BUSY churn
	if err := db.PingContext(ctx); err != nil {
		db.Close()
		return nil, fmt.Errorf("ping sqlite %s: %w", dbPath, err)
	}

	s := &Store{db: db, path: dbPath, dir: dir}
	if err := s.migrate(ctx); err != nil {
		db.Close()
		return nil, err
	}
	log.Info("database ready", "path", dbPath)
	return s, nil
}

// DB exposes the underlying handle for later milestones.
func (s *Store) DB() *sql.DB { return s.db }

// DataDir is the root of persistent data.
func (s *Store) DataDir() string { return s.dir }

// Ping verifies the database is still reachable (used by /healthz).
func (s *Store) Ping(ctx context.Context) error { return s.db.PingContext(ctx) }

// Close flushes and closes the database.
func (s *Store) Close() error { return s.db.Close() }

// waitForMount blocks until path sits on an external filesystem or the timeout expires.
func waitForMount(ctx context.Context, path string, timeout time.Duration, log *slog.Logger) error {
	clean := filepath.Clean(path)
	deadline := time.Now().Add(timeout)
	logged := false
	for {
		if mount, ok := backingMount(clean); ok {
			if logged {
				log.Info("storage mounted", "path", clean, "mount", mount)
			}
			return nil
		}
		if !logged {
			log.Warn("waiting for storage mount", "path", clean, "timeout", timeout.String())
			logged = true
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("%s is not on an external filesystem after %s — refusing to start (USB missing?)", clean, timeout)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
}

// backingMount returns the longest mount point containing path.
// ok is false when the path only lives on the root overlay ("/"), which is
// internal flash — exactly what we must never write the database to.
func backingMount(path string) (string, bool) {
	data, err := os.ReadFile("/proc/self/mountinfo")
	if err != nil {
		return "", false
	}
	best := ""
	for _, line := range strings.Split(string(data), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 5 {
			continue
		}
		mnt := strings.ReplaceAll(fields[4], `\040`, " ")
		if path == mnt || strings.HasPrefix(path, strings.TrimSuffix(mnt, "/")+"/") {
			if len(mnt) > len(best) {
				best = mnt
			}
		}
	}
	if best == "" || best == "/" {
		return "", false
	}
	return best, true
}
