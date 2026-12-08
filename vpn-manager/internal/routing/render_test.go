package routing

import (
	"strings"
	"testing"

	"github.com/dhaevyd/vpn-manager/internal/storage"
)

func ifaceFor(id string) string { return "vpn_" + id }

func TestRenderEmpty(t *testing.T) {
	text, rendered, strict, err := Render(RenderInput{InterfaceFor: ifaceFor})
	if err != nil {
		t.Fatalf("Render: %v", err)
	}
	if len(rendered) != 0 || strict {
		t.Fatalf("unexpected output: %+v strict=%v", rendered, strict)
	}
	if !strings.Contains(text, "config pbr 'config'") || !strings.Contains(text, "option enabled '1'") {
		t.Fatalf("missing global config:\n%s", text)
	}
}

func TestRenderDefaultProfileStrict(t *testing.T) {
	text, rendered, strict, err := Render(RenderInput{
		Policies: []storage.PolicyRecord{{
			ID: "p1", Scope: "default", RouteMode: "profile", ProfileID: "abc", Fallback: "block", Enabled: true,
		}},
		InterfaceFor: ifaceFor,
		Uplink:       "wan",
	})
	if err != nil {
		t.Fatalf("Render: %v", err)
	}
	if !strict {
		t.Error("fallback=block must enable strict enforcement")
	}
	if len(rendered) != 1 || rendered[0].Interface != "vpn_abc" {
		t.Fatalf("bad rendered policy: %+v", rendered)
	}
	if !strings.Contains(text, "option src_addr '0.0.0.0/0'") {
		t.Errorf("default policy must match everything via src_addr:\n%s", text)
	}
	if !strings.Contains(text, "option strict_enforcement '1'") {
		t.Errorf("strict enforcement missing:\n%s", text)
	}
}

func TestRenderDeviceAndNetwork(t *testing.T) {
	text, rendered, strict, err := Render(RenderInput{
		Policies: []storage.PolicyRecord{
			{ID: "p1", Scope: "device", Target: "aa:bb:cc:dd:ee:ff", RouteMode: "wan", Fallback: "allow", Enabled: true},
			{ID: "p2", Scope: "network", Target: "192.168.2.0/24", RouteMode: "profile", ProfileID: "xyz", Fallback: "allow", Enabled: true},
			{ID: "p3", Scope: "device", Target: "11:22:33:44:55:66", RouteMode: "profile", ProfileID: "xyz", Fallback: "allow", Enabled: false},
		},
		InterfaceFor: ifaceFor,
	})
	if err != nil {
		t.Fatalf("Render: %v", err)
	}
	if strict {
		t.Error("no policy uses fallback=block, strict should be off")
	}
	if len(rendered) != 2 {
		t.Fatalf("disabled policy must be skipped, got %d", len(rendered))
	}
	if !strings.Contains(text, "option src_addr 'AA:BB:CC:DD:EE:FF'") {
		t.Errorf("device MAC not rendered:\n%s", text)
	}
	if !strings.Contains(text, "option src_addr '192.168.2.0/24'") {
		t.Errorf("network CIDR not rendered:\n%s", text)
	}
	if !strings.Contains(text, "option interface 'wan'") {
		t.Errorf("wan route mode not rendered:\n%s", text)
	}
}

func TestRenderRejectsBadPolicies(t *testing.T) {
	cases := map[string]storage.PolicyRecord{
		"block mode":      {ID: "p1", Scope: "default", RouteMode: "block", Enabled: true},
		"bad MAC":         {ID: "p2", Scope: "device", Target: "zz:zz", RouteMode: "wan", Enabled: true},
		"missing profile": {ID: "p3", Scope: "default", RouteMode: "profile", Enabled: true},
		"network no CIDR": {ID: "p4", Scope: "network", Target: "lan", RouteMode: "wan", Enabled: true},
		"unknown scope":   {ID: "p5", Scope: "planet", RouteMode: "wan", Enabled: true},
		"unknown mode":    {ID: "p6", Scope: "default", RouteMode: "teleport", Enabled: true},
	}
	for name, pol := range cases {
		if _, _, _, err := Render(RenderInput{Policies: []storage.PolicyRecord{pol}, InterfaceFor: ifaceFor}); err == nil {
			t.Errorf("%s: expected error, got none", name)
		}
	}
}

func TestSanitiseName(t *testing.T) {
	if got := sanitise("default-profile abc/../x"); strings.ContainsAny(got, "/. ") {
		t.Errorf("unsafe name: %q", got)
	}
}
