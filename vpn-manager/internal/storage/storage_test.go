package storage

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dhaevyd/vpn-manager/internal/config"
)

func testLogger() *slogLogger { return newTestLogger() }

func TestOpenMigratesAndBacksUp(t *testing.T) {
	dir := t.TempDir()
	cfg := config.Storage{DataDir: dir, InternalDir: filepath.Join(dir, "internal"), RequireMount: false}

	store, err := Open(context.Background(), cfg, testLogger())
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer store.Close()

	ctx := context.Background()
	ver, err := store.SchemaVersion(ctx)
	if err != nil {
		t.Fatalf("SchemaVersion: %v", err)
	}
	if ver != 4 {
		t.Fatalf("schema version = %d, want 4", ver)
	}

	for _, table := range []string{"profiles", "connections", "policies", "events", "meta"} {
		var name string
		err := store.DB().QueryRowContext(ctx,
			`SELECT name FROM sqlite_master WHERE type='table' AND name=?`, table).Scan(&name)
		if err != nil {
			t.Fatalf("table %s missing: %v", table, err)
		}
	}

	if _, err := store.DB().ExecContext(ctx,
		`INSERT INTO profiles (id,name,provider,protocol,config_enc,created_at,updated_at)
		 VALUES ('p1','test','custom','wireguard',x'00','now','now')`); err != nil {
		t.Fatalf("insert profile: %v", err)
	}

	backup, err := store.Backup(ctx, 3)
	if err != nil {
		t.Fatalf("Backup: %v", err)
	}
	info, err := os.Stat(backup)
	if err != nil || info.Size() == 0 {
		t.Fatalf("backup missing or empty: %v", err)
	}
	if !strings.Contains(backup, "backups") {
		t.Fatalf("backup path %q not inside backups dir", backup)
	}
}

func TestMigrationIsIdempotent(t *testing.T) {
	dir := t.TempDir()
	cfg := config.Storage{DataDir: dir, RequireMount: false}

	first, err := Open(context.Background(), cfg, testLogger())
	if err != nil {
		t.Fatalf("first Open: %v", err)
	}
	if err := first.Close(); err != nil {
		t.Fatalf("close: %v", err)
	}

	second, err := Open(context.Background(), cfg, testLogger())
	if err != nil {
		t.Fatalf("second Open: %v", err)
	}
	defer second.Close()

	ver, err := second.SchemaVersion(context.Background())
	if err != nil {
		t.Fatalf("SchemaVersion: %v", err)
	}
	if ver != 4 {
		t.Fatalf("schema version after reopen = %d, want 4", ver)
	}
}

func TestBackingMountRejectsRoot(t *testing.T) {
	if _, ok := backingMount("/"); ok {
		t.Fatal("root filesystem must not be accepted as external storage")
	}
	if _, ok := backingMount("/proc"); !ok {
		t.Fatal("/proc is a mount point but was rejected")
	}
}
