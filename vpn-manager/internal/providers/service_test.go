package providers

import (
	"context"
	"log/slog"
	"os"
	"strings"
	"testing"

	"github.com/dhaevyd/vpn-manager/internal/config"
	"github.com/dhaevyd/vpn-manager/internal/secret"
	"github.com/dhaevyd/vpn-manager/internal/storage"
)

func fixture(t *testing.T) (*Service, *storage.Store) {
	t.Helper()
	dir := t.TempDir()
	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelError}))
	store, err := storage.Open(context.Background(), config.Storage{DataDir: dir, RequireMount: false}, log)
	if err != nil {
		t.Fatalf("store: %v", err)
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
	return NewService(store, box, log), store
}

func TestCreateListDeleteAccount(t *testing.T) {
	svc, _ := fixture(t)
	ctx := context.Background()

	acc, err := svc.Create(ctx, NewAccountInput{Kind: "wireguard", Label: "work-proton", Notes: "downloaded .conf"})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if acc.ID == "" || !strings.HasPrefix(acc.ID, "prov_") {
		t.Fatalf("bad id: %+v", acc)
	}
	if !acc.Capabilities.ConfigImport || acc.Capabilities.Login {
		t.Fatalf("capabilities not reflected: %+v", acc.Capabilities)
	}

	list, err := svc.List(ctx)
	if err != nil || len(list) != 1 {
		t.Fatalf("List: %v len=%d", err, len(list))
	}

	if _, err := svc.Create(ctx, NewAccountInput{Kind: "custom", Label: "work-proton"}); err == nil {
		t.Error("expected duplicate label error")
	}
	if _, err := svc.Create(ctx, NewAccountInput{Kind: "nonsense", Label: "x"}); err == nil {
		t.Error("expected unknown kind error")
	}
	// custom adapter cannot log in, so credentials must be rejected
	if _, err := svc.Create(ctx, NewAccountInput{Kind: "custom", Label: "with-creds", Username: "u", Password: "p"}); err == nil {
		t.Error("expected credentials rejection for a provider without login capability")
	}
	if _, err := svc.Create(ctx, NewAccountInput{Kind: "custom", Label: ""}); err == nil {
		t.Error("expected label validation error")
	}

	if err := svc.Delete(ctx, acc.ID); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if list, _ := svc.List(ctx); len(list) != 0 {
		t.Error("account not deleted")
	}
}

func TestCredentialsEncrypted(t *testing.T) {
	svc, store := fixture(t)
	ctx := context.Background()

	// Register a fake adapter with login capability so credentials are accepted.
	all = append(all, fakeLoginProvider{})
	t.Cleanup(func() { all = all[:len(all)-1] })

	acc, err := svc.Create(ctx, NewAccountInput{Kind: "fakelogin", Label: "acct", Username: "user1", Password: "sup3rsecret"})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if !acc.HasCreds {
		t.Error("expected has_credentials")
	}

	recs, err := store.ListProviderAccounts(ctx)
	if err != nil || len(recs) != 1 {
		t.Fatalf("ListProviderAccounts: %v", err)
	}
	if strings.Contains(string(recs[0].CredentialsEnc), "sup3rsecret") {
		t.Fatal("password stored in plaintext")
	}
}
