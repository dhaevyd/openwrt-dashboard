package storage

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// PolicyRecord is one routing policy row.
type PolicyRecord struct {
	ID        string
	Scope     string // default | device | network
	Target    string // "" for default, MAC for device, network name for network
	RouteMode string // profile | wan | block
	ProfileID string
	Fallback  string // block | allow
	Enabled   bool
	CreatedAt string
	UpdatedAt string
}

// CreatePolicy inserts a routing policy.
func (s *Store) CreatePolicy(ctx context.Context, p PolicyRecord) error {
	now := time.Now().UTC().Format(time.RFC3339)
	p.CreatedAt, p.UpdatedAt = now, now
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO policies (id, scope, target, route_mode, profile_id, fallback, enabled, created_at, updated_at)
		 VALUES (?, ?, ?, ?, NULLIF(?, ''), ?, ?, ?, ?)`,
		p.ID, p.Scope, p.Target, p.RouteMode, p.ProfileID, p.Fallback, boolToInt(p.Enabled), p.CreatedAt, p.UpdatedAt)
	if err != nil {
		if isUniqueViolation(err) {
			return fmt.Errorf("a policy already exists for %s %q", p.Scope, p.Target)
		}
		return fmt.Errorf("insert policy: %w", err)
	}
	return nil
}

// ListPolicies returns every policy.
func (s *Store) ListPolicies(ctx context.Context) ([]PolicyRecord, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, scope, target, route_mode, COALESCE(profile_id,''), fallback, enabled, created_at, updated_at
		 FROM policies ORDER BY scope, target`)
	if err != nil {
		return nil, fmt.Errorf("list policies: %w", err)
	}
	defer rows.Close()

	var out []PolicyRecord
	for rows.Next() {
		var (
			p       PolicyRecord
			enabled int
		)
		if err := rows.Scan(&p.ID, &p.Scope, &p.Target, &p.RouteMode, &p.ProfileID, &p.Fallback, &enabled, &p.CreatedAt, &p.UpdatedAt); err != nil {
			return nil, err
		}
		p.Enabled = enabled == 1
		out = append(out, p)
	}
	return out, rows.Err()
}

// GetPolicy loads one policy.
func (s *Store) GetPolicy(ctx context.Context, id string) (PolicyRecord, error) {
	var (
		p       PolicyRecord
		enabled int
	)
	err := s.db.QueryRowContext(ctx,
		`SELECT id, scope, target, route_mode, COALESCE(profile_id,''), fallback, enabled, created_at, updated_at
		 FROM policies WHERE id = ?`, id).
		Scan(&p.ID, &p.Scope, &p.Target, &p.RouteMode, &p.ProfileID, &p.Fallback, &enabled, &p.CreatedAt, &p.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return p, ErrNotFound
	}
	if err != nil {
		return p, fmt.Errorf("get policy: %w", err)
	}
	p.Enabled = enabled == 1
	return p, nil
}

// DeletePolicy removes a policy.
func (s *Store) SetPolicyEnabled(ctx context.Context, id string, enabled bool) error {
	res, err := s.db.ExecContext(ctx,
		`UPDATE policies SET enabled = ?, updated_at = ? WHERE id = ?`,
		boolToInt(enabled), time.Now().UTC(), id)
	if err != nil {
		return fmt.Errorf("set policy enabled: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Store) DeletePolicy(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM policies WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("delete policy: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

func isUniqueViolation(err error) bool {
	return err != nil && (contains(err.Error(), "UNIQUE") || contains(err.Error(), "unique"))
}

func contains(haystack, needle string) bool {
	return len(haystack) >= len(needle) && (func() bool {
		for i := 0; i+len(needle) <= len(haystack); i++ {
			if haystack[i:i+len(needle)] == needle {
				return true
			}
		}
		return false
	})()
}
