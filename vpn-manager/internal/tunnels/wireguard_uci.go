package tunnels

import (
	"context"
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"

	"github.com/dhaevyd/vpn-manager/internal/wireguard"
)

// WGDriver manages WireGuard tunnels through OpenWrt's own UCI/netifd stack.
// netifd owns the interface; we never program wg directly.
type WGDriver struct {
	// ConnectTimeout is how long Connect waits for netifd to report "up".
	ConnectTimeout time.Duration
}

// Protocol identifies this driver.
func (d *WGDriver) Protocol() string { return "wireguard" }

// Validate checks the parsed profile.
func (d *WGDriver) Validate(p Profile) error {
	if p.WG.PrivateKey == "" {
		return fmt.Errorf("profile %s: missing private key", p.ID)
	}
	return p.WG.Validate()
}

// Prepare writes the UCI sections for this profile (replacing any previous
// ones) and reloads network configuration, without bringing it up.
func (d *WGDriver) Prepare(ctx context.Context, p Profile) (string, error) {
	iface := InterfaceName(p.Name)
	if iface == "" {
		return "", fmt.Errorf("profile %s: cannot derive interface name from name %q", p.ID, p.Name)
	}

	if err := d.removeSections(ctx, iface); err != nil {
		return "", err
	}

	set := func(option, value string) error {
		_, err := commandRunner(ctx, "uci", "set", fmt.Sprintf("network.%s.%s=%s", iface, option, value))
		return err
	}
	addList := func(option, value string) error {
		_, err := commandRunner(ctx, "uci", "add_list", fmt.Sprintf("network.%s.%s=%s", iface, option, value))
		return err
	}

	if _, err := commandRunner(ctx, "uci", "set", "network."+iface+"=interface"); err != nil {
		return "", err
	}
	steps := []struct {
		fn    func(string, string) error
		key   string
		value string
	}{
		{set, "proto", "wireguard"},
		{set, "private_key", p.WG.PrivateKey},
	}
	for _, s := range steps {
		if err := s.fn(s.key, s.value); err != nil {
			return "", err
		}
	}
	for _, addr := range p.WG.Addresses {
		if err := addList("addresses", addr); err != nil {
			return "", err
		}
	}
	for _, dns := range p.WG.DNS {
		if err := addList("dns", dns); err != nil {
			return "", err
		}
	}
	if p.WG.ListenPort > 0 {
		if err := set("listen_port", strconv.Itoa(p.WG.ListenPort)); err != nil {
			return "", err
		}
	}
	if p.WG.MTU > 0 {
		if err := set("mtu", strconv.Itoa(p.WG.MTU)); err != nil {
			return "", err
		}
	}

	for i, peer := range p.WG.Peers {
		section := fmt.Sprintf("network.%s_peer%d", iface, i+1)
		if _, err := commandRunner(ctx, "uci", "set", section+"=wireguard_"+iface); err != nil {
			return "", err
		}
		if _, err := commandRunner(ctx, "uci", "set", section+".public_key="+peer.PublicKey); err != nil {
			return "", err
		}
		if peer.PresharedKey != "" {
			if _, err := commandRunner(ctx, "uci", "set", section+".preshared_key="+peer.PresharedKey); err != nil {
				return "", err
			}
		}
		if peer.Endpoint != "" {
			host, port, err := net.SplitHostPort(peer.Endpoint)
			if err != nil {
				return "", fmt.Errorf("peer %d endpoint: %w", i+1, err)
			}
			if _, err := commandRunner(ctx, "uci", "set", section+".endpoint_host="+host); err != nil {
				return "", err
			}
			if _, err := commandRunner(ctx, "uci", "set", section+".endpoint_port="+port); err != nil {
				return "", err
			}
		}
		if peer.PersistentKeepalive > 0 {
			if _, err := commandRunner(ctx, "uci", "set",
				section+".persistent_keepalive="+strconv.Itoa(peer.PersistentKeepalive)); err != nil {
				return "", err
			}
		}
		for _, allowed := range peer.AllowedIPs {
			if _, err := commandRunner(ctx, "uci", "add_list", section+".allowed_ips="+allowed); err != nil {
				return "", err
			}
		}
		// Do NOT set route_allowed_ips=1: netifd would inject kernel routes for
		// AllowedIPs (including 0.0.0.0/0) immediately on UCI reload, even while
		// the tunnel is down, hijacking the default route. Routing is managed
		// entirely by the vpn-manager policy routing engine.
	}

	if err := ensureFirewallZone(ctx, iface); err != nil {
		return "", fmt.Errorf("firewall zone: %w", err)
	}
	if _, err := commandRunner(ctx, "uci", "commit", "network"); err != nil {
		return "", err
	}
	// `ubus call network reload` does not re-parse newly added sections on
	// 25.x — the init script is what actually reloads netifd's config.
	if _, err := commandRunner(ctx, "/etc/init.d/network", "reload"); err != nil {
		return "", fmt.Errorf("reload network: %w", err)
	}
	// Wait until netifd knows about the interface before anyone calls ifup.
	if err := d.waitAvailable(ctx, iface, 15*time.Second); err != nil {
		return iface, err
	}
	return iface, nil
}

// Connect prepares and brings the interface up, then waits for netifd.
func (d *WGDriver) Connect(ctx context.Context, p Profile) (string, error) {
	iface, err := d.Prepare(ctx, p)
	if err != nil {
		return iface, err
	}
	if st, serr := d.Status(ctx, iface); serr == nil && st.Up {
		return iface, nil
	}
	if _, err := commandRunner(ctx, "ifup", iface); err != nil {
		return iface, fmt.Errorf("ifup %s: %w", iface, err)
	}

	timeout := d.ConnectTimeout
	if timeout == 0 {
		timeout = 25 * time.Second
	}
	deadline := time.Now().Add(timeout)
	for {
		st, serr := d.Status(ctx, iface)
		if serr == nil && st.Up {
			return iface, nil
		}
		if time.Now().After(deadline) {
			return iface, fmt.Errorf("interface %s did not come up within %s", iface, timeout)
		}
		select {
		case <-ctx.Done():
			return iface, ctx.Err()
		case <-time.After(time.Second):
		}
	}
}

// Disconnect brings the interface down but keeps its UCI sections.
//
// This is deliberate: pbr needs the interface to exist to install its marking
// rule, so a down-but-configured tunnel fails closed instead of leaking.
func (d *WGDriver) Disconnect(ctx context.Context, iface string) error {
	if _, err := commandRunner(ctx, "ifdown", iface); err != nil {
		// An interface that was never up is not an error here.
		if !strings.Contains(err.Error(), "not found") {
			d := err.Error()
			if !strings.Contains(d, "Interface") {
				return err
			}
		}
	}
	return nil
}

// RemoveConfig tears the interface configuration out of UCI (profile delete).
func (d *WGDriver) RemoveConfig(ctx context.Context, iface string) error {
	_, _ = commandRunner(ctx, "ifdown", iface)
	removeFirewallZone(ctx, iface)

	if err := d.removeSections(ctx, iface); err != nil {
		return err
	}
	if _, err := commandRunner(ctx, "uci", "commit", "network"); err != nil {
		return err
	}
	_, err := commandRunner(ctx, "/etc/init.d/network", "reload")
	return err
}

// Status asks netifd for the interface state.
func (d *WGDriver) Status(ctx context.Context, iface string) (Status, error) {
	out, err := commandRunner(ctx, "ubus", "call", "network.interface."+iface, "status")
	st := Status{Interface: iface}
	if err != nil {
		// Unknown interface: report down rather than failing the dashboard.
		if strings.Contains(err.Error(), "Not found") || strings.Contains(err.Error(), "not found") {
			return st, nil
		}
		return st, err
	}
	st.Up = strings.Contains(out, `"up": true`) || strings.Contains(out, `"up":true`)
	if uptime := extractInt(out, "uptime"); uptime > 0 {
		st.Uptime = uptime
	}
	return st, nil
}

// Statistics reads peer counters from the kernel via `wg show <iface> dump`.
func (d *WGDriver) Statistics(ctx context.Context, iface string) ([]PeerStats, error) {
	out, err := commandRunner(ctx, "wg", "show", iface, "dump")
	if err != nil {
		return nil, err
	}
	return parseWGDump(out), nil
}

// parseWGDump parses `wg show <iface> dump`. The first line describes the
// interface itself and is skipped.
func parseWGDump(out string) []PeerStats {
	lines := strings.Split(strings.TrimSpace(out), "\n")
	if len(lines) < 2 {
		return []PeerStats{}
	}
	stats := make([]PeerStats, 0, len(lines)-1)
	for _, line := range lines[1:] {
		fields := strings.Split(line, "\t")
		if len(fields) < 8 {
			continue
		}
		handshake, _ := strconv.ParseInt(fields[4], 10, 64)
		rx, _ := strconv.ParseInt(fields[5], 10, 64)
		tx, _ := strconv.ParseInt(fields[6], 10, 64)
		var allowed []string
		if fields[3] != "(none)" && fields[3] != "" {
			allowed = strings.Split(fields[3], ",")
		}
		endpoint := fields[2]
		if endpoint == "(none)" {
			endpoint = ""
		}
		stats = append(stats, PeerStats{
			PublicKey:       fields[0],
			Endpoint:        endpoint,
			AllowedIPs:      allowed,
			LatestHandshake: handshake,
			ReceiveBytes:    rx,
			TransmitBytes:   tx,
		})
	}
	return stats
}

// ensureFirewallZone creates a firewall zone for the VPN interface with
// masquerade enabled so policy-routed clients get proper NAT. It also adds a
// lan -> zone forwarding rule: fw4 zones default to forward=REJECT, so without
// it every policy-routed client is blocked even while the tunnel is up.
func ensureFirewallZone(ctx context.Context, iface string) error {
	// Find an existing zone for this interface or create one.
	out, _ := commandRunner(ctx, "uci", "show", "firewall")
	zoneName := "vpnman_" + iface
	if !strings.Contains(out, ".network='"+iface+"'") && !strings.Contains(out, ".network="+iface) {
		section, err := commandRunner(ctx, "uci", "add", "firewall", "zone")
		if err != nil {
			return fmt.Errorf("uci add firewall zone: %w", err)
		}
		section = strings.TrimSpace(section)
		if section == "" {
			section = "@zone[-1]"
		}
		cmds := [][]string{
			{"uci", "set", "firewall." + section + ".name=" + zoneName},
			{"uci", "set", "firewall." + section + ".network=" + iface},
			{"uci", "set", "firewall." + section + ".input=REJECT"},
			{"uci", "set", "firewall." + section + ".output=ACCEPT"},
			{"uci", "set", "firewall." + section + ".forward=REJECT"},
			{"uci", "set", "firewall." + section + ".masq=1"},
			{"uci", "set", "firewall." + section + ".mtu_fix=1"},
		}
		for _, cmd := range cmds {
			if _, err := commandRunner(ctx, cmd[0], cmd[1:]...); err != nil {
				return fmt.Errorf("uci set firewall zone field: %w", err)
			}
		}
	}
	if err := ensureLanForwarding(ctx, zoneName); err != nil {
		return err
	}
	if _, err := commandRunner(ctx, "uci", "commit", "firewall"); err != nil {
		return fmt.Errorf("uci commit firewall: %w", err)
	}
	_, _ = commandRunner(ctx, "service", "firewall", "reload")
	return nil
}

// ensureLanForwarding makes sure lan traffic may be forwarded into zoneName.
func ensureLanForwarding(ctx context.Context, zoneName string) error {
	out, err := commandRunner(ctx, "uci", "show", "firewall")
	if err != nil {
		return fmt.Errorf("uci show firewall: %w", err)
	}
	if strings.Contains(out, ".dest='"+zoneName+"'") || strings.Contains(out, ".dest="+zoneName) {
		return nil
	}
	section, err := commandRunner(ctx, "uci", "add", "firewall", "forwarding")
	if err != nil {
		return fmt.Errorf("uci add firewall forwarding: %w", err)
	}
	section = strings.TrimSpace(section)
	if section == "" {
		return fmt.Errorf("uci add firewall forwarding: empty section")
	}
	if _, err := commandRunner(ctx, "uci", "set", "firewall."+section+".src=lan"); err != nil {
		return fmt.Errorf("uci set forwarding src: %w", err)
	}
	if _, err := commandRunner(ctx, "uci", "set", "firewall."+section+".dest="+zoneName); err != nil {
		return fmt.Errorf("uci set forwarding dest: %w", err)
	}
	return nil
}

// removeFirewallZone removes the vpn-manager firewall zone for an interface.
func removeFirewallZone(ctx context.Context, iface string) {
	out, err := commandRunner(ctx, "uci", "show", "firewall")
	if err != nil {
		return
	}
	zoneName := "vpnman_" + iface
	for _, line := range strings.Split(out, "\n") {
		trimmed := strings.TrimSpace(line)
		isZone := strings.Contains(trimmed, ".name="+zoneName) || strings.Contains(trimmed, ".name='"+zoneName+"'")
		isForwarding := strings.Contains(trimmed, ".dest="+zoneName) || strings.Contains(trimmed, ".dest='"+zoneName+"'") ||
			strings.Contains(trimmed, ".src="+zoneName) || strings.Contains(trimmed, ".src='"+zoneName+"'")
		if !isZone && !isForwarding {
			continue
		}
		parts := strings.SplitN(trimmed, ".", 2)
		if len(parts) == 2 {
			section := strings.SplitN(parts[1], ".", 2)[0]
			_, _ = commandRunner(ctx, "uci", "delete", "firewall."+section)
		}
	}
	_, _ = commandRunner(ctx, "uci", "commit", "firewall")
	_, _ = commandRunner(ctx, "service", "firewall", "reload")
}

func (d *WGDriver) removeSections(ctx context.Context, iface string) error {
	// Drop every peer section belonging to this interface first.
	out, err := commandRunner(ctx, "uci", "show", "network")
	if err != nil {
		return fmt.Errorf("uci show network: %w", err)
	}
	for _, line := range strings.Split(out, "\n") {
		trimmed := strings.TrimSpace(line)
		if !strings.HasPrefix(trimmed, "network.") {
			continue
		}
		name, rest, ok := strings.Cut(trimmed, "=")
		if !ok {
			continue
		}
		section := strings.TrimPrefix(name, "network.")
		switch {
		case rest == "wireguard_"+iface:
			if _, err := commandRunner(ctx, "uci", "delete", "network."+section); err != nil {
				return err
			}
		case section == iface:
			if _, err := commandRunner(ctx, "uci", "delete", "network."+section); err != nil {
				return err
			}
		}
	}
	return nil
}

// InterfaceName derives the managed interface name for a profile.
// It uses the profile name so the UCI interface is human-readable.
func InterfaceName(profileName string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(profileName) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		} else if r == '-' || r == '_' || r == ' ' {
			b.WriteRune('_')
		}
		if b.Len() == 11 {
			break
		}
	}
	if b.Len() == 0 {
		return ""
	}
	return "vpn_" + b.String()
}

// waitAvailable polls netifd until the interface is registered with the
// wireguard proto handler.
func (d *WGDriver) waitAvailable(ctx context.Context, iface string, timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	for {
		out, err := commandRunner(ctx, "ubus", "call", "network.interface."+iface, "status")
		if err == nil && strings.Contains(out, `"available": true`) && strings.Contains(out, `"proto": "wireguard"`) {
			return nil
		}
		if time.Now().After(deadline) {
			snippet := out
			if len(snippet) > 200 {
				snippet = snippet[:200]
			}
			return fmt.Errorf("netifd did not pick up %s within %s: %s", iface, timeout, snippet)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(500 * time.Millisecond):
		}
	}
}

// extractInt pulls a numeric JSON field out of a ubus response without pulling
// in a full decoder for the loosely-typed netifd payload.
func extractInt(payload, key string) int64 {
	idx := strings.Index(payload, `"`+key+`":`)
	if idx < 0 {
		return 0
	}
	rest := payload[idx+len(key)+3:]
	end := 0
	for end < len(rest) && (rest[end] >= '0' && rest[end] <= '9') {
		end++
	}
	if end == 0 {
		return 0
	}
	v, err := strconv.ParseInt(rest[:end], 10, 64)
	if err != nil {
		return 0
	}
	return v
}

var _ Driver = (*WGDriver)(nil)
var _ = wireguard.Config{}
