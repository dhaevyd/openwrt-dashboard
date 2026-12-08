package providers

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"

	"github.com/dhaevyd/vpn-manager/internal/secret"
	"github.com/dhaevyd/vpn-manager/internal/storage"
)

// Credentials are stored encrypted and never returned by the API.
type Credentials struct {
	Username string `json:"username,omitempty"`
	Password string `json:"password,omitempty"`
	Notes    string `json:"notes,omitempty"`
}

// Service manages registered provider accounts.
type Service struct {
	store *storage.Store
	box   *secret.Box
	log   *slog.Logger
}

// NewService builds the provider service.
func NewService(store *storage.Store, box *secret.Box, log *slog.Logger) *Service {
	return &Service{store: store, box: box, log: log}
}

// AccountView is the redacted provider representation for the dashboard.
type AccountView struct {
	ID           string       `json:"id"`
	Kind         string       `json:"kind"`
	Label        string       `json:"label"`
	Notes        string       `json:"notes,omitempty"`
	Protocol     string       `json:"protocol"`
	TunnelReady  bool         `json:"tunnel_ready"`
	HasCreds     bool         `json:"has_credentials"`
	Capabilities Capabilities `json:"capabilities"`
	CreatedAt    string       `json:"created_at"`
	UpdatedAt    string       `json:"updated_at"`
}

// NewAccountInput is the API payload for registering a provider.
type NewAccountInput struct {
	Kind     string `json:"kind"`
	Label    string `json:"label"`
	Username string `json:"username"`
	Password string `json:"password"`
	Notes    string `json:"notes"`
}

// Create registers a provider account.
func (s *Service) Create(ctx context.Context, in NewAccountInput) (AccountView, error) {
	kind := strings.ToLower(strings.TrimSpace(in.Kind))
	label := strings.TrimSpace(in.Label)
	if label == "" {
		return AccountView{}, fmt.Errorf("label is required")
	}
	if kind == "" {
		kind = "wireguard"
	}

	adapter, found := Find(kind)
	if !found {
		return AccountView{}, fmt.Errorf("unknown provider kind %q", kind)
	}
	// Credentials only make sense for adapters that can log in.
	if (in.Username != "" || in.Password != "") && !adapter.Capabilities().Login {
		return AccountView{}, fmt.Errorf("provider %q does not support credentials; leave username/password empty", kind)
	}

	var (
		enc []byte
		err error
	)
	// Notes are not secret and live in their own column; only login material is
	// sealed, so has_credentials keeps meaning "this account can log in".
	if in.Username != "" || in.Password != "" {
		payload, merr := json.Marshal(Credentials{Username: in.Username, Password: in.Password})
		if merr != nil {
			return AccountView{}, fmt.Errorf("encode credentials: %w", merr)
		}
		enc, err = s.box.Seal(payload)
		if err != nil {
			return AccountView{}, fmt.Errorf("encrypt credentials: %w", err)
		}
	}

	id, err := accountID()
	if err != nil {
		return AccountView{}, err
	}

	rec := storage.ProviderAccountRecord{
		ID:             id,
		Kind:           kind,
		Label:          label,
		CredentialsEnc: enc,
		Notes:          strings.TrimSpace(in.Notes),
	}
	if err := s.store.CreateProviderAccount(ctx, rec); err != nil {
		return AccountView{}, err
	}
	_ = s.store.AppendEvent(ctx, "provider.added", fmt.Sprintf(`{"id":%q,"kind":%q,"label":%q}`, id, kind, label))
	s.log.Info("provider account registered", "kind", kind, "label", label)

	saved, err := s.store.GetProviderAccount(ctx, id)
	if err != nil {
		return AccountView{}, err
	}
	return toView(saved), nil
}

// Update edits a provider account. Only label, notes and (optionally) login
// credentials change; the kind stays fixed so existing tunnels keep resolving.
func (s *Service) Update(ctx context.Context, id string, in NewAccountInput) (AccountView, error) {
	rec, err := s.store.GetProviderAccount(ctx, id)
	if err != nil {
		return AccountView{}, err
	}
	label := strings.TrimSpace(in.Label)
	if label == "" {
		label = rec.Label
	}
	adapter, found := Find(rec.Kind)
	if !found {
		return AccountView{}, fmt.Errorf("unknown provider kind %q", rec.Kind)
	}

	// Replace credentials only when new login material is supplied.
	enc := rec.CredentialsEnc
	if in.Username != "" || in.Password != "" {
		if !adapter.Capabilities().Login {
			return AccountView{}, fmt.Errorf("provider %q does not support credentials", rec.Kind)
		}
		payload, merr := json.Marshal(Credentials{Username: in.Username, Password: in.Password})
		if merr != nil {
			return AccountView{}, fmt.Errorf("encode credentials: %w", merr)
		}
		enc, err = s.box.Seal(payload)
		if err != nil {
			return AccountView{}, fmt.Errorf("encrypt credentials: %w", err)
		}
	}

	rec.Label = label
	rec.Notes = strings.TrimSpace(in.Notes)
	rec.CredentialsEnc = enc
	if err := s.store.UpdateProviderAccount(ctx, rec); err != nil {
		return AccountView{}, err
	}
	_ = s.store.AppendEvent(ctx, "provider.updated", fmt.Sprintf(`{"id":%q,"label":%q}`, id, label))
	s.log.Info("provider account updated", "kind", rec.Kind, "label", label)

	saved, err := s.store.GetProviderAccount(ctx, id)
	if err != nil {
		return AccountView{}, err
	}
	return toView(saved), nil
}

// List returns registered provider accounts.
func (s *Service) List(ctx context.Context) ([]AccountView, error) {
	recs, err := s.store.ListProviderAccounts(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]AccountView, 0, len(recs))
	for _, r := range recs {
		out = append(out, toView(r))
	}
	return out, nil
}

// Delete removes a provider account.
func (s *Service) Delete(ctx context.Context, id string) error {
	if err := s.store.DeleteProviderAccount(ctx, id); err != nil {
		return err
	}
	_ = s.store.AppendEvent(ctx, "provider.removed", fmt.Sprintf(`{"id":%q}`, id))
	return nil
}

func toView(r storage.ProviderAccountRecord) AccountView {
	view := AccountView{
		ID:        r.ID,
		Kind:      r.Kind,
		Label:     r.Label,
		Notes:     r.Notes,
		HasCreds:  len(r.CredentialsEnc) > 0,
		CreatedAt: r.CreatedAt,
		UpdatedAt: r.UpdatedAt,
	}
	if adapter, ok := Find(r.Kind); ok {
		view.Capabilities = adapter.Capabilities()
		view.Protocol = adapter.Protocol()
		view.TunnelReady = adapter.TunnelReady()
	}
	return view
}

// GetByLabel looks up an account by label (used to validate a new tunnel).
func (s *Service) GetByLabel(ctx context.Context, label string) (AccountView, bool, error) {
	recs, err := s.store.ListProviderAccounts(ctx)
	if err != nil {
		return AccountView{}, false, err
	}
	for _, r := range recs {
		if r.Label == label {
			return toView(r), true, nil
		}
	}
	return AccountView{}, false, nil
}

func accountID() (string, error) {
	buf := make([]byte, 6)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return "prov_" + hex.EncodeToString(buf), nil
}
