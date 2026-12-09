package routing

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"strings"

	"github.com/dhaevyd/vpn-manager/internal/storage"
)

// NewPolicyInput is the API payload for policy creation.
type NewPolicyInput struct {
	Scope     string `json:"scope"`
	Target    string `json:"target"`
	RouteMode string `json:"route_mode"`
	ProfileID string `json:"profile_id"`
	Fallback  string `json:"fallback"`
}

// CreatePolicy validates, stores and immediately applies a policy.
func (m *Manager) CreatePolicy(ctx context.Context, in NewPolicyInput) (storage.PolicyRecord, error) {
	in.Scope = strings.ToLower(strings.TrimSpace(in.Scope))
	in.RouteMode = strings.ToLower(strings.TrimSpace(in.RouteMode))
	in.Fallback = strings.ToLower(strings.TrimSpace(in.Fallback))
	in.Target = strings.TrimSpace(in.Target)

	if in.Scope == "" {
		in.Scope = "default"
	}
	if in.Fallback == "" {
		// Default fail-open: tunnel down means normal WAN routing, not blackhole.
		in.Fallback = "allow"
	}

	switch in.Scope {
	case "default":
		in.Target = ""
	case "device":
		in.Target = strings.ToUpper(in.Target)
		if len(in.Target) != 17 || strings.Count(in.Target, ":") != 5 {
			return storage.PolicyRecord{}, fmt.Errorf("device policies need a MAC address (aa:bb:cc:dd:ee:ff)")
		}
	case "network":
		if !strings.Contains(in.Target, "/") {
			return storage.PolicyRecord{}, fmt.Errorf("network policies need a CIDR target (e.g. 192.168.2.0/24)")
		}
	default:
		return storage.PolicyRecord{}, fmt.Errorf("scope must be default|device|network")
	}

	switch in.RouteMode {
	case "profile":
		if in.ProfileID == "" {
			return storage.PolicyRecord{}, fmt.Errorf("route_mode=profile needs a profile_id")
		}
		if _, err := m.store.GetProfile(ctx, in.ProfileID); err != nil {
			return storage.PolicyRecord{}, fmt.Errorf("profile %s: %w", in.ProfileID, err)
		}
	case "wan":
		in.ProfileID = ""
	case "block":
		// pbr cannot blackhole a source directly; fallback=block on a tunnel
		// policy is the supported way to fail closed.
		return storage.PolicyRecord{}, fmt.Errorf("route_mode=block is not supported; use route_mode=profile with fallback=block")
	default:
		return storage.PolicyRecord{}, fmt.Errorf("route_mode must be profile|wan")
	}

	if in.Fallback != "block" && in.Fallback != "allow" {
		return storage.PolicyRecord{}, fmt.Errorf("fallback must be block|allow")
	}

	id, err := policyID()
	if err != nil {
		return storage.PolicyRecord{}, err
	}

	rec := storage.PolicyRecord{
		ID:        id,
		Scope:     in.Scope,
		Target:    in.Target,
		RouteMode: in.RouteMode,
		ProfileID: in.ProfileID,
		Fallback:  in.Fallback,
		Enabled:   true,
	}
	if err := m.store.CreatePolicy(ctx, rec); err != nil {
		return storage.PolicyRecord{}, err
	}
	_ = m.store.AppendEvent(ctx, "routing.policy_changed", fmt.Sprintf(`{"id":%q,"action":"created"}`, id))

	if _, rerr := m.Reconcile(ctx); rerr != nil {
		// The policy is stored, but the network was rolled back to the previous
		// state. Surface this so the operator can fix the cause.
		return rec, fmt.Errorf("policy saved but routing apply failed: %w", rerr)
	}
	return rec, nil
}

// ListPolicies returns stored policies.
func (m *Manager) ListPolicies(ctx context.Context) ([]storage.PolicyRecord, error) {
	return m.store.ListPolicies(ctx)
}

// DeletePolicy removes a policy and reconciles routing.
func (m *Manager) DeletePolicy(ctx context.Context, id string) error {
	if err := m.store.DeletePolicy(ctx, id); err != nil {
		return err
	}
	_ = m.store.AppendEvent(ctx, "routing.policy_changed", fmt.Sprintf(`{"id":%q,"action":"deleted"}`, id))
	_, err := m.Reconcile(ctx)
	return err
}

func (m *Manager) SetPolicyEnabled(ctx context.Context, id string, enabled bool) error {
	if err := m.store.SetPolicyEnabled(ctx, id, enabled); err != nil {
		return err
	}
	action := "enabled"
	if !enabled {
		action = "disabled"
	}
	_ = m.store.AppendEvent(ctx, "routing.policy_changed", fmt.Sprintf(`{"id":%q,"action":%q}`, id, action))
	_, err := m.Reconcile(ctx)
	return err
}

func policyID() (string, error) {
	buf := make([]byte, 6)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return "pol_" + hex.EncodeToString(buf), nil
}
