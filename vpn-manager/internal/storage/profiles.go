package storage

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// ErrNotFound is returned when a row does not exist.
var ErrNotFound = errors.New("not found")

// ProfileRecord is a stored tunnel profile. ConfigEnc holds the encrypted
// configuration JSON; it never leaves the daemon.
type ProfileRecord struct {
	ID        string
	Name      string
	Provider  string
	Protocol  string
	ConfigEnc []byte
	Enabled   bool
	CreatedAt string
	UpdatedAt string
}

// ConnectionRecord is the persisted state of one tunnel interface.
type ConnectionRecord struct {
	ID          string
	ProfileID   string
	Iface       string
	State       string
	LastError   string
	ConnectedAt string
	UpdatedAt   string
}

// CreateProfile inserts a profile.
func (s *Store) CreateProfile(ctx context.Context, p ProfileRecord) error {
	now := time.Now().UTC().Format(time.RFC3339)
	if p.CreatedAt == "" {
		p.CreatedAt = now
	}
	p.UpdatedAt = now

	_, err := s.db.ExecContext(ctx,
		`INSERT INTO profiles (id, name, provider, protocol, config_enc, enabled, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		p.ID, p.Name, p.Provider, p.Protocol, p.ConfigEnc, boolToInt(p.Enabled), p.CreatedAt, p.UpdatedAt)
	if err != nil {
		return fmt.Errorf("insert profile: %w", err)
	}
	return nil
}

// ListProfiles returns every profile, newest first.
func (s *Store) ListProfiles(ctx context.Context) ([]ProfileRecord, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, name, provider, protocol, config_enc, enabled, created_at, updated_at
		 FROM profiles ORDER BY created_at DESC`)
	if err != nil {
		return nil, fmt.Errorf("list profiles: %w", err)
	}
	defer rows.Close()

	var out []ProfileRecord
	for rows.Next() {
		var (
			p       ProfileRecord
			enabled int
		)
		if err := rows.Scan(&p.ID, &p.Name, &p.Provider, &p.Protocol, &p.ConfigEnc, &enabled, &p.CreatedAt, &p.UpdatedAt); err != nil {
			return nil, err
		}
		p.Enabled = enabled == 1
		out = append(out, p)
	}
	return out, rows.Err()
}

// GetProfile loads one profile by id.
func (s *Store) GetProfile(ctx context.Context, id string) (ProfileRecord, error) {
	var (
		p       ProfileRecord
		enabled int
	)
	err := s.db.QueryRowContext(ctx,
		`SELECT id, name, provider, protocol, config_enc, enabled, created_at, updated_at
		 FROM profiles WHERE id = ?`, id).
		Scan(&p.ID, &p.Name, &p.Provider, &p.Protocol, &p.ConfigEnc, &enabled, &p.CreatedAt, &p.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return p, ErrNotFound
	}
	if err != nil {
		return p, fmt.Errorf("get profile: %w", err)
	}
	p.Enabled = enabled == 1
	return p, nil
}

// UpdateProfile rewrites name, provider, protocol and encrypted config.
func (s *Store) UpdateProfile(ctx context.Context, p ProfileRecord) error {
	p.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	res, err := s.db.ExecContext(ctx,
		`UPDATE profiles SET name = ?, provider = ?, protocol = ?, config_enc = ?, updated_at = ?
		 WHERE id = ?`,
		p.Name, p.Provider, p.Protocol, p.ConfigEnc, p.UpdatedAt, p.ID)
	if err != nil {
		return fmt.Errorf("update profile: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteProfile removes a profile and its connections.
func (s *Store) DeleteProfile(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM profiles WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("delete profile: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// SetProfileEnabled toggles the enabled flag on a profile.
func (s *Store) SetProfileEnabled(ctx context.Context, id string, enabled bool) error {
	res, err := s.db.ExecContext(ctx,
		`UPDATE profiles SET enabled = ?, updated_at = ? WHERE id = ?`,
		boolToInt(enabled), time.Now().UTC().Format(time.RFC3339), id)
	if err != nil {
		return fmt.Errorf("set profile enabled: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// UpsertConnection writes the connection row for a profile.
func (s *Store) UpsertConnection(ctx context.Context, c ConnectionRecord) error {
	now := time.Now().UTC().Format(time.RFC3339)
	if c.UpdatedAt == "" {
		c.UpdatedAt = now
	}
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO connections (id, profile_id, iface, state, last_error, connected_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(profile_id) DO UPDATE SET
		   iface = excluded.iface,
		   state = excluded.state,
		   last_error = excluded.last_error,
		   connected_at = excluded.connected_at,
		   updated_at = excluded.updated_at`,
		c.ID, c.ProfileID, c.Iface, c.State, c.LastError, c.ConnectedAt, c.UpdatedAt)
	if err != nil {
		return fmt.Errorf("upsert connection: %w", err)
	}
	return nil
}

// ConnectionByProfile returns the connection row for a profile, if any.
func (s *Store) ConnectionByProfile(ctx context.Context, profileID string) (ConnectionRecord, bool, error) {
	var c ConnectionRecord
	err := s.db.QueryRowContext(ctx,
		`SELECT id, profile_id, iface, state, COALESCE(last_error,''), COALESCE(connected_at,''), updated_at
		 FROM connections WHERE profile_id = ?`, profileID).
		Scan(&c.ID, &c.ProfileID, &c.Iface, &c.State, &c.LastError, &c.ConnectedAt, &c.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return c, false, nil
	}
	if err != nil {
		return c, false, fmt.Errorf("get connection: %w", err)
	}
	return c, true, nil
}

// ListConnections returns all connection rows.
func (s *Store) ListConnections(ctx context.Context) ([]ConnectionRecord, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, profile_id, iface, state, COALESCE(last_error,''), COALESCE(connected_at,''), updated_at
		 FROM connections ORDER BY updated_at DESC`)
	if err != nil {
		return nil, fmt.Errorf("list connections: %w", err)
	}
	defer rows.Close()

	var out []ConnectionRecord
	for rows.Next() {
		var c ConnectionRecord
		if err := rows.Scan(&c.ID, &c.ProfileID, &c.Iface, &c.State, &c.LastError, &c.ConnectedAt, &c.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
