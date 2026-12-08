package wireguard

import (
	"strings"
	"testing"

	"golang.zx2c4.com/wireguard/wgctrl/wgtypes"
)

func sampleConf(t *testing.T) string {
	t.Helper()
	priv, err := wgtypes.GeneratePrivateKey()
	if err != nil {
		t.Fatal(err)
	}
	pub, err := wgtypes.GeneratePrivateKey()
	if err != nil {
		t.Fatal(err)
	}
	return `[Interface]
PrivateKey = ` + priv.String() + `
Address = 10.2.0.2/32, fd00::2/128
DNS = 1.1.1.1, 9.9.9.9
ListenPort = 51820
MTU = 1420

[Peer]
PublicKey = ` + pub.PublicKey().String() + `
PresharedKey = ` + func() string { k, _ := wgtypes.GenerateKey(); return k.String() }() + `
Endpoint = vpn.example.com:51820
AllowedIPs = 0.0.0.0/0, ::/0
PersistentKeepalive = 25
`
}

func TestParseValid(t *testing.T) {
	cfg, err := Parse(sampleConf(t))
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	if len(cfg.Addresses) != 2 || len(cfg.DNS) != 2 {
		t.Fatalf("unexpected addresses/dns: %+v", cfg)
	}
	if cfg.ListenPort != 51820 || cfg.MTU != 1420 {
		t.Fatalf("unexpected ports: %+v", cfg)
	}
	if len(cfg.Peers) != 1 {
		t.Fatalf("peers = %d", len(cfg.Peers))
	}
	if cfg.Peers[0].PersistentKeepalive != 25 {
		t.Fatalf("keepalive = %d", cfg.Peers[0].PersistentKeepalive)
	}
	if cfg.PublicKey() == "" {
		t.Fatal("derived public key is empty")
	}
}

func TestRedactedStripsSecrets(t *testing.T) {
	cfg, err := Parse(sampleConf(t))
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	safe := cfg.Redacted()
	if safe.PrivateKey != "" {
		t.Error("private key leaked through Redacted()")
	}
	if safe.PublicKey() != "" {
		t.Error("public key must not be derivable from redacted config")
	}
	for _, p := range safe.Peers {
		if p.PresharedKey != "" {
			t.Error("preshared key leaked through Redacted()")
		}
	}
	if len(safe.Peers[0].AllowedIPs) == 0 {
		t.Error("allowed IPs should survive redaction")
	}
}

func TestParseRejects(t *testing.T) {
	valid := sampleConf(t)
	priv, _ := wgtypes.GeneratePrivateKey()
	cases := map[string]string{
		"empty":              "",
		"missing private":    "[Interface]\nAddress = 10.0.0.2/32\n[Peer]\nPublicKey = " + priv.PublicKey().String() + "\nAllowedIPs = 0.0.0.0/0\n",
		"garbage private":    "[Interface]\nPrivateKey = notakey\nAddress = 10.0.0.2/32\n",
		"missing address":    strings.Replace(valid, "Address = 10.2.0.2/32, fd00::2/128\n", "", 1),
		"bad cidr":           strings.Replace(valid, "10.2.0.2/32", "10.2.0.2/99", 1),
		"bad dns":            strings.Replace(valid, "DNS = 1.1.1.1, 9.9.9.9", "DNS = not-an-ip", 1),
		"unknown option":     strings.Replace(valid, "MTU = 1420", "Frobnicate = yes", 1),
		"no peers":           valid[:strings.Index(valid, "[Peer]")],
		"bad endpoint":       strings.Replace(valid, "vpn.example.com:51820", "vpn.example.com", 1),
		"missing allowedips": strings.Replace(valid, "AllowedIPs = 0.0.0.0/0, ::/0\n", "", 1),
	}
	for name, body := range cases {
		if _, err := Parse(body); err == nil {
			t.Errorf("%s: expected error, got none", name)
		}
	}
}
