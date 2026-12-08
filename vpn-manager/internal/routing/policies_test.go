package routing

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dhaevyd/vpn-manager/internal/config"
	"github.com/dhaevyd/vpn-manager/internal/secret"
	"github.com/dhaevyd/vpn-manager/internal/storage"
	"github.com/dhaevyd/vpn-manager/internal/tunnels"
	"golang.zx2c4.com/wireguard/wgctrl/wgtypes"
)

func newRoutingFixture(t *testing.T) (*Manager, *tunnels.Manager, *storage.Store, string) {
	t.Helper()
	dir := t.TempDir()
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelError}))
	store, err := storage.Open(context.Background(), config.Storage{DataDir: dir, RequireMount: false}, log)
	if err != nil {
		t.Fatalf("store: %v", err)
	}
	t.Cleanup(func() { store.Close() })

	key, _ := secret.LoadOrCreateKey(dir)
	box, _ := secret.New(key)
	tm := tunnels.NewManager(store, box, log)

	rm := NewManager(store, log, "wan", dir, filepath.Join(dir, "internal"))
	rm.configPath = filepath.Join(dir, "config", "pbr")

	// never touch the host: pretend nftables reflects the enabled flag
	rm.runner = func(ctx context.Context, name string, args ...string) (string, error) {
		if !strings.Contains(name, "nft") {
			return "", nil // service reloads always succeed in tests
		}
		raw, err := os.ReadFile(rm.configPath)
		if err != nil || !strings.Contains(string(raw), "option enabled '1'") {
			return "", errors.New("no such table")
		}
		return "table inet fw4 {\n\tchain pbr_prerouting {\n\t\tmeta mark & 0x00ff0000 != 0 return\n\t\tmeta mark 0x00000000 goto pbr_mark_0x020000\n\t}\n}", nil
	}
	return rm, tm, store, dir
}

func TestCreatePolicyValidation(t *testing.T) {
	rm, _, store, _ := newRoutingFixture(t)
	ctx := context.Background()

	if _, err := rm.CreatePolicy(ctx, NewPolicyInput{Scope: "device", Target: "not-a-mac", RouteMode: "wan"}); err == nil {
		t.Error("expected MAC validation error")
	}
	if _, err := rm.CreatePolicy(ctx, NewPolicyInput{Scope: "default", RouteMode: "profile"}); err == nil {
		t.Error("expected missing profile error")
	}
	if _, err := rm.CreatePolicy(ctx, NewPolicyInput{Scope: "default", RouteMode: "block"}); err == nil {
		t.Error("expected block-mode rejection")
	}
	if _, err := rm.CreatePolicy(ctx, NewPolicyInput{Scope: "default", RouteMode: "wan", Fallback: "maybe"}); err == nil {
		t.Error("expected fallback validation error")
	}

	pol, err := rm.CreatePolicy(ctx, NewPolicyInput{Scope: "default", RouteMode: "wan", Fallback: "allow"})
	if err != nil {
		t.Fatalf("CreatePolicy: %v", err)
	}
	list, err := rm.ListPolicies(ctx)
	if err != nil || len(list) != 1 {
		t.Fatalf("ListPolicies: %v len=%d", err, len(list))
	}
	if _, err := rm.CreatePolicy(ctx, NewPolicyInput{Scope: "default", RouteMode: "wan"}); err == nil {
		t.Error("expected duplicate scope+target rejection")
	}
	if err := rm.DeletePolicy(ctx, pol.ID); err != nil {
		t.Fatalf("DeletePolicy: %v", err)
	}
	if list, _ := store.ListPolicies(ctx); len(list) != 0 {
		t.Errorf("policy not deleted")
	}
}

func TestReconcileWritesDisabledConfigWhenNoPolicies(t *testing.T) {
	rm, _, _, _ := newRoutingFixture(t)

	status, err := rm.Reconcile(context.Background())
	if err != nil {
		t.Fatalf("Reconcile: %v", err)
	}
	if status.Enabled || len(status.Policies) != 0 {
		t.Fatalf("unexpected status: %+v", status)
	}
	raw, err := os.ReadFile(rm.configPath)
	if err != nil {
		t.Fatalf("read written config: %v", err)
	}
	if !contains(string(raw), "option enabled '0'") {
		t.Errorf("expected disabled config, got:\n%s", raw)
	}
}

func contains(s, sub string) bool {
	return len(sub) == 0 || (len(s) >= len(sub) && stringsContains(s, sub))
}

func stringsContains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

var _ = wgtypes.Key{}
