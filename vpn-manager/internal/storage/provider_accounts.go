package storage

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// ProviderAccountRecord is a registered provider (credentials encrypted).
type ProviderAccountRecord struct {
	ID             string
	Kind           string
	Label          string
	CredentialsEnc []byte
	Notes          string
	CreatedAt      string
	UpdatedAt      string
}

// CreateProviderAccount inserts a provider account.
func (s *Store) CreateProviderAccount(ctx context.Context, r ProviderAccountRecord) error {
	now := time.Now().UTC().Format(time.RFC3339)
	r.CreatedAt, r.UpdatedAt = now, now
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO provider_accounts (id, kind, label, credentials_enc, notes, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		r.ID, r.Kind, r.Label, r.CredentialsEnc, r.Notes, r.CreatedAt, r.UpdatedAt)
	if err != nil {
		if isUniqueViolation(err) {
			return fmt.Errorf("a provider labelled %q already exists", r.Label)
		}
		return fmt.Errorf("insert provider account: %w", err)
	}
	return nil
}

// ListProviderAccounts returns all provider accounts.
func (s *Store) ListProviderAccounts(ctx context.Context) ([]ProviderAccountRecord, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, kind, label, credentials_enc, COALESCE(notes,''), created_at, updated_at
		 FROM provider_accounts ORDER BY label`)
	if err != nil {
		return nil, fmt.Errorf("list provider accounts: %w", err)
	}
	defer rows.Close()

	var out []ProviderAccountRecord
	for rows.Next() {
		var r ProviderAccountRecord
		if err := rows.Scan(&r.ID, &r.Kind, &r.Label, &r.CredentialsEnc, &r.Notes, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// GetProviderAccount loads one provider account.
func (s *Store) GetProviderAccount(ctx context.Context, id string) (ProviderAccountRecord, error) {
	var r ProviderAccountRecord
	err := s.db.QueryRowContext(ctx,
		`SELECT id, kind, label, credentials_enc, COALESCE(notes,''), created_at, updated_at
		 FROM provider_accounts WHERE id = ?`, id).
		Scan(&r.ID, &r.Kind, &r.Label, &r.CredentialsEnc, &r.Notes, &r.CreatedAt, &r.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return r, ErrNotFound
	}
	if err != nil {
		return r, fmt.Errorf("get provider account: %w", err)
	}
	return r, nil
}

// UpdateProviderAccount rewrites label, notes and encrypted credentials.
func (s *Store) UpdateProviderAccount(ctx context.Context, r ProviderAccountRecord) error {
	r.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	res, err := s.db.ExecContext(ctx,
		`UPDATE provider_accounts SET label = ?, notes = ?, credentials_enc = ?, updated_at = ? WHERE id = ?`,
		r.Label, r.Notes, r.CredentialsEnc, r.UpdatedAt, r.ID)
	if err != nil {
		if isUniqueViolation(err) {
			return fmt.Errorf("a provider labelled %q already exists", r.Label)
		}
		return fmt.Errorf("update provider account: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteProviderAccount removes a provider account.
func (s *Store) DeleteProviderAccount(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM provider_accounts WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("delete provider account: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}
