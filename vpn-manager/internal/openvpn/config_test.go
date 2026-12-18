package openvpn

import (
	"strings"
	"testing"
)

const sample = `client
dev tun
proto udp
remote vpn.example.com 1194
redirect-gateway def1
auth-user-pass
cipher AES-256-GCM
<ca>
-----BEGIN CERTIFICATE-----
MIIB
-----END CERTIFICATE-----
</ca>
`

func TestParse(t *testing.T) {
	c, err := Parse(sample)
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	if !c.NeedsAuth || c.Remotes[0] != "vpn.example.com:1194" {
		t.Fatalf("bad config: %+v", c)
	}
	if err := c.Validate(); err == nil {
		t.Fatal("expected missing credentials error")
	}
	out := c.Render("tun_x", "/a/x.auth")
	for _, want := range []string{"dev tun_x\n", "route-nopull\n", "auth-user-pass /a/x.auth\n", "MIIB"} {
		if !strings.Contains(out, want) {
			t.Errorf("render missing %q", want)
		}
	}
	if strings.Contains(out, "redirect-gateway def1") || strings.Contains(out, "dev tun\n") {
		t.Errorf("managed directives kept:\n%s", out)
	}
}

func TestInlineCredentials(t *testing.T) {
	c, err := Parse(sample + "<auth-user-pass>\nbob\nhunter2\n</auth-user-pass>\n")
	if err != nil {
		t.Fatal(err)
	}
	if c.Username != "bob" || c.Password != "hunter2" || strings.Contains(c.Body, "hunter2") {
		t.Fatalf("credentials not extracted: %+v", c)
	}
}

func TestRejects(t *testing.T) {
	bad := []string{
		"up /tmp/x.sh", "--up /tmp/x.sh", `"up" /tmp/x.sh`, `u\p /tmp/x.sh`,
		"down x", "route-up x", "plugin x.so", "script-security 2", "tls-verify x",
		"management 0.0.0.0 1", "config /etc/x", "cd /", "setenv PATH /tmp", "iproute /tmp/x",
		"ca /etc/ca.crt", "<up>\nx\n</up>", "<connection>\nup x\n</connection>",
		"#" + strings.Repeat("a", 300) + " up x", "verb 3\rup x",
	}
	for _, line := range bad {
		if _, err := Parse(sample + line + "\n"); err == nil {
			t.Errorf("accepted %q", line)
		}
	}
	if _, err := Parse("[Interface]\nPrivateKey = x"); err == nil {
		t.Error("accepted a WireGuard config")
	}
}
