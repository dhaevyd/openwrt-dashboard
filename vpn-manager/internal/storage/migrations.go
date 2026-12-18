package storage

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

// migration is one ordered schema step. Never edit an applied migration —
// add a new one instead.
type migration struct {
	version int
	name    string
	sql     string
	// noForeignKeys stops a table rebuild from cascading deletes into child rows.
	noForeignKeys bool
}

const baselineV1 = `
CREATE TABLE IF NOT EXISTS schema_migrations (
	version    INTEGER PRIMARY KEY,
	applied_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
);`

const coreV2 = `
CREATE TABLE IF NOT EXISTS profiles (
	id          TEXT PRIMARY KEY,
	name        TEXT NOT NULL UNIQUE,
	provider    TEXT NOT NULL DEFAULT 'custom',
	protocol    TEXT NOT NULL CHECK (protocol IN ('wireguard')),
	config_enc  BLOB NOT NULL,
	enabled     INTEGER NOT NULL DEFAULT 1,
	created_at  TEXT NOT NULL,
	updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS connections (
	id           TEXT PRIMARY KEY,
	profile_id   TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
	iface        TEXT NOT NULL UNIQUE,
	state        TEXT NOT NULL CHECK (state IN ('down','preparing','connecting','connected','error')),
	last_error   TEXT,
	connected_at TEXT,
	updated_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS policies (
	id         TEXT PRIMARY KEY,
	scope      TEXT NOT NULL CHECK (scope IN ('default','device','network')),
	target     TEXT NOT NULL DEFAULT '',
	route_mode TEXT NOT NULL CHECK (route_mode IN ('profile','wan','block')),
	profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
	fallback   TEXT NOT NULL DEFAULT 'block' CHECK (fallback IN ('block','allow')),
	enabled    INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS policies_scope_target ON policies(scope, target);

CREATE TABLE IF NOT EXISTS events (
	id         INTEGER PRIMARY KEY AUTOINCREMENT,
	type       TEXT NOT NULL,
	payload    TEXT NOT NULL,
	created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS events_created_at ON events(created_at);`

const connectionsIndexV3 = `
CREATE UNIQUE INDEX IF NOT EXISTS connections_profile ON connections(profile_id);`

const providerAccountsV4 = `
CREATE TABLE IF NOT EXISTS provider_accounts (
	id              TEXT PRIMARY KEY,
	kind            TEXT NOT NULL,
	label           TEXT NOT NULL UNIQUE,
	credentials_enc BLOB,
	notes           TEXT,
	created_at      TEXT NOT NULL,
	updated_at      TEXT NOT NULL
);`

// SQLite cannot alter a CHECK constraint, so the table is rebuilt.
const openvpnV5 = `
CREATE TABLE profiles_new (
	id          TEXT PRIMARY KEY,
	name        TEXT NOT NULL UNIQUE,
	provider    TEXT NOT NULL DEFAULT 'custom',
	protocol    TEXT NOT NULL CHECK (protocol IN ('wireguard','openvpn')),
	config_enc  BLOB NOT NULL,
	enabled     INTEGER NOT NULL DEFAULT 1,
	created_at  TEXT NOT NULL,
	updated_at  TEXT NOT NULL
);
INSERT INTO profiles_new SELECT id, name, provider, protocol, config_enc, enabled, created_at, updated_at FROM profiles;
DROP TABLE profiles;
ALTER TABLE profiles_new RENAME TO profiles;`

var migrations = []migration{
	{version: 1, name: "baseline", sql: baselineV1},
	{version: 2, name: "core", sql: coreV2},
	{version: 3, name: "connections_profile_index", sql: connectionsIndexV3},
	{version: 4, name: "provider_accounts", sql: providerAccountsV4},
	{version: 5, name: "openvpn_protocol", sql: openvpnV5, noForeignKeys: true},
}

// migrate applies every migration newer than the recorded schema version,
// each in its own transaction.
func (s *Store) migrate(ctx context.Context) error {
	if _, err := s.db.ExecContext(ctx, baselineV1); err != nil {
		return fmt.Errorf("apply baseline schema: %w", err)
	}

	applied, err := s.appliedVersions(ctx)
	if err != nil {
		return err
	}

	for _, m := range migrations {
		if applied[m.version] {
			continue
		}
		if err := s.applyMigration(ctx, m); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) appliedVersions(ctx context.Context) (map[int]bool, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT version FROM schema_migrations`)
	if err != nil {
		return nil, fmt.Errorf("read schema_migrations: %w", err)
	}
	defer rows.Close()

	out := map[int]bool{}
	for rows.Next() {
		var v int
		if err := rows.Scan(&v); err != nil {
			return nil, err
		}
		out[v] = true
	}
	return out, rows.Err()
}

func (s *Store) applyMigration(ctx context.Context, m migration) error {
	// The pragma is ignored inside a transaction. The pool holds one
	// connection, so it applies to the transaction below.
	if m.noForeignKeys {
		if _, err := s.db.ExecContext(ctx, `PRAGMA foreign_keys=OFF`); err != nil {
			return fmt.Errorf("disable foreign keys: %w", err)
		}
		defer s.db.ExecContext(ctx, `PRAGMA foreign_keys=ON`)
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin migration %d: %w", m.version, err)
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx, m.sql); err != nil {
		return fmt.Errorf("apply migration %d (%s): %w", m.version, m.name, err)
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT OR REPLACE INTO schema_migrations (version, applied_at) VALUES (?, ?)`,
		m.version, time.Now().UTC().Format(time.RFC3339)); err != nil {
		return fmt.Errorf("record migration %d: %w", m.version, err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit migration %d: %w", m.version, err)
	}
	return nil
}

// SchemaVersion reports the highest applied migration.
func (s *Store) SchemaVersion(ctx context.Context) (int, error) {
	var v sql.NullInt64
	if err := s.db.QueryRowContext(ctx, `SELECT MAX(version) FROM schema_migrations`).Scan(&v); err != nil {
		return 0, err
	}
	if !v.Valid {
		return 0, nil
	}
	return int(v.Int64), nil
}

// lastEventAppend records an event row (used by later milestones for the
// WebSocket feed).
func (s *Store) AppendEvent(ctx context.Context, typ, payload string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO events (type, payload, created_at) VALUES (?, ?, ?)`,
		typ, payload, time.Now().UTC().Format(time.RFC3339))
	return err
}
