package storage

import (
	"context"
	"testing"

	"github.com/dhaevyd/vpn-manager/internal/config"
)

// Rebuilding profiles must not cascade into connections or null out policies.
func TestOpenVPNMigrationKeepsChildRows(t *testing.T) {
	ctx := context.Background()
	s, err := Open(ctx, config.Storage{DataDir: t.TempDir()}, testLogger())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()

	// Rewind to the v4 state with data in place, then migrate again.
	for _, q := range []string{
		`DELETE FROM schema_migrations WHERE version = 5`,
		`INSERT INTO profiles (id,name,protocol,config_enc,created_at,updated_at) VALUES ('p','n','wireguard',x'00','t','t')`,
		`INSERT INTO connections (id,profile_id,iface,state,updated_at) VALUES ('c','p','vpn_n','down','t')`,
		`INSERT INTO policies (id,scope,route_mode,profile_id,created_at,updated_at) VALUES ('r','default','profile','p','t','t')`,
	} {
		if _, err := s.db.ExecContext(ctx, q); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.migrate(ctx); err != nil {
		t.Fatal(err)
	}

	var conns, linked, fk int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM connections`).Scan(&conns)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM policies WHERE profile_id = 'p'`).Scan(&linked)
	_ = s.db.QueryRow(`PRAGMA foreign_keys`).Scan(&fk)
	if conns != 1 || linked != 1 || fk != 1 {
		t.Fatalf("connections=%d linked policies=%d foreign_keys=%d", conns, linked, fk)
	}
	if _, err := s.db.ExecContext(ctx, `UPDATE profiles SET protocol = 'openvpn'`); err != nil {
		t.Fatalf("openvpn still rejected: %v", err)
	}
}
