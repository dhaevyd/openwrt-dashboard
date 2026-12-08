package tunnels

import (
	"context"
	"log/slog"
	"os"
	"strings"
	"testing"

	"github.com/dhaevyd/vpn-manager/internal/config"
	"github.com/dhaevyd/vpn-manager/internal/secret"
	"github.com/dhaevyd/vpn-manager/internal/storage"
	"golang.zx2c4.com/wireguard/wgctrl/wgtypes"
)

func newTestManager(t *testing.T) (*Manager, *storage.Store) {
	t.Helper()
	dir := t.TempDir()
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelError}))

	store, err := storage.Open(context.Background(), config.Storage{DataDir: dir, RequireMount: false}, log)
	if err != nil {
		t.Fatalf("open store: %v", err)
	}
	t.Cleanup(func() { store.Close() })

	key, err := secret.LoadOrCreateKey(dir)
	if err != nil {
		t.Fatalf("key: %v", err)
	}
	box, err := secret.New(key)
	if err != nil {
		t.Fatalf("box: %v", err)
	}
	return NewManager(store, box, log), store
}

func testConf(t *testing.T) string {
	t.Helper()
	priv, _ := wgtypes.GeneratePrivateKey()
	peer, _ := wgtypes.GeneratePrivateKey()
	return `[Interface]
PrivateKey = ` + priv.String() + `
Address = 10.9.0.2/32

[Peer]
PublicKey = ` + peer.PublicKey().String() + `
Endpoint = 192.0.2.10:51820
AllowedIPs = 10.99.0.0/24
PersistentKeepalive = 25
`
}

func TestCreateListGetDelete(t *testing.T) {
	mgr, _ := newTestManager(t)
	ctx := context.Background()

	created, err := mgr.Create(ctx, NewProfileInput{Name: "test-wg", Config: testConf(t)})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if created.ID == "" || created.Interface == "" {
		t.Fatalf("bad created profile: %+v", created)
	}
	if created.Protocol != "wireguard" || created.Provider != "wireguard" {
		t.Fatalf("defaults not applied: %+v", created)
	}

	list, err := mgr.List(ctx)
	if err != nil || len(list) != 1 {
		t.Fatalf("List: %v len=%d", err, len(list))
	}
	if strings.Contains(strings.ToLower(created.PublicKey), "private") {
		t.Error("suspicious public key field")
	}

	got, err := mgr.Get(ctx, created.ID)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if got.Peers[0].Endpoint != "192.0.2.10:51820" {
		t.Fatalf("endpoint lost: %+v", got.Peers[0])
	}

	if err := mgr.Delete(ctx, created.ID); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if _, err := mgr.Get(ctx, created.ID); !IsNotFound(err) {
		t.Fatalf("expected not found after delete, got %v", err)
	}
}

func TestCreateRejectsBadInput(t *testing.T) {
	mgr, _ := newTestManager(t)
	ctx := context.Background()

	if _, err := mgr.Create(ctx, NewProfileInput{Name: "x", Config: "nonsense"}); err == nil {
		t.Error("expected validation error for bad config")
	}
	if _, err := mgr.Create(ctx, NewProfileInput{Name: "", Config: testConf(t)}); err == nil {
		t.Error("expected error for empty name")
	}
	first, err := mgr.Create(ctx, NewProfileInput{Name: "dup", Config: testConf(t)})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	_ = first
	if _, err := mgr.Create(ctx, NewProfileInput{Name: "dup", Config: testConf(t)}); err == nil {
		t.Error("expected duplicate name error")
	}
	if _, err := mgr.Create(ctx, NewProfileInput{Name: "y", Protocol: "openvpn", Config: testConf(t)}); err == nil {
		t.Error("expected unsupported protocol error")
	}
}

func TestSecretsEncryptedAtRest(t *testing.T) {
	mgr, store := newTestManager(t)
	ctx := context.Background()

	conf := testConf(t)
	if _, err := mgr.Create(ctx, NewProfileInput{Name: "secretive", Config: conf}); err != nil {
		t.Fatalf("Create: %v", err)
	}

	recs, err := store.ListProfiles(ctx)
	if err != nil || len(recs) != 1 {
		t.Fatalf("ListProfiles: %v", err)
	}
	// The private key must not appear anywhere in the stored blob.
	privLine := ""
	for _, line := range strings.Split(conf, "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "PrivateKey") {
			privLine = strings.TrimSpace(strings.SplitN(line, "=", 2)[1])
		}
	}
	if privLine == "" {
		t.Fatal("test config has no private key")
	}
	if strings.Contains(string(recs[0].ConfigEnc), privLine) {
		t.Fatal("private key stored in plaintext")
	}
}
