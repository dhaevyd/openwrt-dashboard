// Package routing renders and applies policy routing through the pbr package.
// OpenWrt stays responsible for nftables; this package is the orchestration
// layer only.
package routing

import (
	"fmt"
	"net"
	"sort"
	"strings"

	"github.com/dhaevyd/vpn-manager/internal/storage"
)

// RenderedPolicy is one policy section as written to /etc/config/pbr.
type RenderedPolicy struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	Interface string   `json:"interface"`
	Sources   []string `json:"sources,omitempty"`
	Fallback  string   `json:"fallback"`
	Scope     string   `json:"scope"`
	Target    string   `json:"target"`
}

// RenderInput is everything the renderer needs.
type RenderInput struct {
	Policies []storage.PolicyRecord
	// InterfaceFor maps a profile id to its managed interface name.
	InterfaceFor func(profileID string) string
	Uplink       string // e.g. "wan"
}

// Render produces the /etc/config/pbr content.
//
// Rules of the road:
//   - scope=default  -> no source list (all LAN traffic)
//   - scope=device   -> source = client MAC (pbr matches ether saddr)
//   - scope=network  -> source = CIDR supplied as the target
//   - route_mode=wan -> policy targets the WAN uplink (explicit "go direct")
//   - route_mode=profile -> policy targets the tunnel interface
//   - route_mode=block -> not supported by pbr directly; rejected earlier
//
// strict_enforcement is enabled when at least one policy demands blocking on
// failure, which is what makes a dead tunnel fail closed instead of leaking.
func Render(in RenderInput) (string, []RenderedPolicy, bool, error) {
	uplink := in.Uplink
	if uplink == "" {
		uplink = "wan"
	}

	var (
		rendered []RenderedPolicy
		strict   bool
	)

	policies := append([]storage.PolicyRecord(nil), in.Policies...)
	sort.Slice(policies, func(i, j int) bool {
		if policies[i].Scope != policies[j].Scope {
			return policies[i].Scope < policies[j].Scope
		}
		return policies[i].Target < policies[j].Target
	})

	for _, p := range policies {
		if !p.Enabled {
			continue
		}

		rp := RenderedPolicy{
			ID:       p.ID,
			Name:     fmt.Sprintf("%s-%s", p.Scope, strings.TrimSpace(p.Target+" "+p.RouteMode)),
			Fallback: p.Fallback,
			Scope:    p.Scope,
			Target:   p.Target,
		}

		switch p.RouteMode {
		case "wan":
			rp.Interface = uplink
		case "profile":
			if p.ProfileID == "" {
				return "", nil, false, fmt.Errorf("policy %s: route_mode=profile without a profile", p.ID)
			}
			iface := in.InterfaceFor(p.ProfileID)
			if iface == "" {
				return "", nil, false, fmt.Errorf("policy %s: unknown profile %s", p.ID, p.ProfileID)
			}
			rp.Interface = iface
		case "block":
			return "", nil, false, fmt.Errorf("policy %s: route_mode=block is not supported by pbr; use fallback=block on a tunnel policy", p.ID)
		default:
			return "", nil, false, fmt.Errorf("policy %s: unknown route_mode %q", p.ID, p.RouteMode)
		}

		switch p.Scope {
		case "default":
			// pbr rejects a policy with no match field, so "everything" is
			// expressed as the whole IPv4 space.
			rp.Sources = []string{"0.0.0.0/0"}
		case "device":
			hw, err := net.ParseMAC(strings.TrimSpace(p.Target))
			if err != nil || len(hw) != 6 {
				return "", nil, false, fmt.Errorf("policy %s: invalid MAC %q", p.ID, p.Target)
			}
			rp.Sources = []string{strings.ToUpper(hw.String())}
		case "network":
			_, ipNet, err := net.ParseCIDR(strings.TrimSpace(p.Target))
			if err != nil {
				return "", nil, false, fmt.Errorf("policy %s: network scope needs a valid CIDR target, got %q", p.ID, p.Target)
			}
			rp.Sources = []string{ipNet.String()}
		default:
			return "", nil, false, fmt.Errorf("policy %s: unknown scope %q", p.ID, p.Scope)
		}

		if p.Fallback == "block" {
			strict = true
		}
		rendered = append(rendered, rp)
	}

	var b strings.Builder
	b.WriteString("# Managed by vpn-manager — do not edit by hand.\n")
	b.WriteString("config pbr 'config'\n")
	b.WriteString("\toption enabled '1'\n")
	if strict {
		b.WriteString("\toption strict_enforcement '1'\n")
	} else {
		b.WriteString("\toption strict_enforcement '0'\n")
	}
	b.WriteString("\toption ipv6_enabled '0'\n")
	b.WriteString("\toption resolv_trigger '0'\n")
	b.WriteString("\toption resolver_set 'none'\n")
	fmt.Fprintf(&b, "\toption uplink_interface '%s'\n\n", uplink)

	for i, rp := range rendered {
		fmt.Fprintf(&b, "config policy 'vpnman_%d'\n", i+1)
		b.WriteString("\toption enabled '1'\n")
		fmt.Fprintf(&b, "\toption name '%s'\n", sanitise(rp.Name))
		fmt.Fprintf(&b, "\toption interface '%s'\n", rp.Interface)
		b.WriteString("\toption chain 'prerouting'\n")
		b.WriteString("\toption proto 'all'\n")
		if len(rp.Sources) > 0 {
			fmt.Fprintf(&b, "\toption src_addr '%s'\n", strings.Join(rp.Sources, " "))
		}
		b.WriteString("\n")
	}
	return b.String(), rendered, strict, nil
}

// disabledConfig is what we write when no policies are configured, so pbr
// leaves the routing table untouched.
const disabledConfig = `# Managed by vpn-manager — do not edit by hand.
config pbr 'config'
	option enabled '0'
`

func sanitise(s string) string {
	out := strings.Map(func(r rune) rune {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9':
			return r
		case r == ' ' || r == '-' || r == '_':
			return '-'
		default:
			return -1
		}
	}, s)
	if len(out) > 60 {
		out = out[:60]
	}
	return out
}
