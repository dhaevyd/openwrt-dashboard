package tunnels

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const ovpnInit = "/etc/init.d/openvpn"

// OVPNDriver runs OpenVPN clients through OpenWrt's openvpn init script and
// exposes each tunnel to netifd (and therefore pbr) as a proto "none" interface.
type OVPNDriver struct {
	ConfigDir      string // where .ovpn files are written
	SysDir         string // /sys/class/net
	ConnectTimeout time.Duration
}

// NewOVPNDriver returns a driver with router defaults.
func NewOVPNDriver() *OVPNDriver {
	// A subdirectory: the init script auto-starts *.conf in /etc/openvpn itself.
	return &OVPNDriver{ConfigDir: "/etc/openvpn/vpn-manager", SysDir: "/sys/class/net"}
}

// Protocol identifies this driver.
func (d *OVPNDriver) Protocol() string { return "openvpn" }

// Validate checks the parsed profile.
func (d *OVPNDriver) Validate(p Profile) error { return p.OVPN.Validate() }

// deviceName maps vpn_<name> to tun_<name>. pbr recognises a tun* device as an
// OpenVPN tunnel.
func deviceName(iface string) string { return "tun_" + strings.TrimPrefix(iface, "vpn_") }

func (d *OVPNDriver) confPath(iface string) string {
	return filepath.Join(d.ConfigDir, iface+".ovpn")
}

func (d *OVPNDriver) authPath(iface string) string {
	return filepath.Join(d.ConfigDir, iface+".auth")
}

func uci(ctx context.Context, args ...string) error {
	_, err := commandRunner(ctx, "uci", args...)
	return err
}

// Prepare writes the profile and UCI sections without starting the tunnel.
func (d *OVPNDriver) Prepare(ctx context.Context, p Profile) (string, error) {
	iface := InterfaceName(p.Name)
	if iface == "" {
		return "", fmt.Errorf("profile %s: cannot derive interface name from name %q", p.ID, p.Name)
	}
	if err := os.MkdirAll(d.ConfigDir, 0o700); err != nil {
		return "", fmt.Errorf("create %s: %w", d.ConfigDir, err)
	}
	// Credentials go to a root-only file, never onto a command line.
	if p.OVPN.UsesAuth() {
		creds := p.OVPN.Username + "\n" + p.OVPN.Password + "\n"
		if err := os.WriteFile(d.authPath(iface), []byte(creds), 0o600); err != nil {
			return "", fmt.Errorf("write credentials: %w", err)
		}
	}
	conf := p.OVPN.Render(deviceName(iface), d.authPath(iface))
	if err := os.WriteFile(d.confPath(iface), []byte(conf), 0o600); err != nil {
		return "", fmt.Errorf("write profile: %w", err)
	}

	for _, kv := range []string{
		"network." + iface + "=interface",
		"network." + iface + ".proto=none",
		"network." + iface + ".device=" + deviceName(iface),
		"openvpn." + iface + "=openvpn",
		"openvpn." + iface + ".config=" + d.confPath(iface),
		"openvpn." + iface + ".enabled=0",
	} {
		if err := uci(ctx, "set", kv); err != nil {
			return "", err
		}
	}
	if err := ensureFirewallZone(ctx, iface); err != nil {
		return "", fmt.Errorf("firewall zone: %w", err)
	}
	for _, pkg := range []string{"network", "openvpn"} {
		if err := uci(ctx, "commit", pkg); err != nil {
			return "", err
		}
	}
	if _, err := commandRunner(ctx, "/etc/init.d/network", "reload"); err != nil {
		return "", fmt.Errorf("reload network: %w", err)
	}
	return iface, nil
}

// Connect prepares the profile, starts OpenVPN and waits for an address.
func (d *OVPNDriver) Connect(ctx context.Context, p Profile) (string, error) {
	if _, err := os.Stat(ovpnInit); err != nil && d.ConfigDir == "/etc/openvpn/vpn-manager" {
		return "", fmt.Errorf("OpenVPN is not installed on the router: redeploy the agent from the dashboard to install it")
	}
	iface := InterfaceName(p.Name)
	_, _ = commandRunner(ctx, ovpnInit, "stop", iface)

	iface, err := d.Prepare(ctx, p)
	if err != nil {
		return iface, err
	}
	if err := uci(ctx, "set", "openvpn."+iface+".enabled=1"); err != nil {
		return iface, err
	}
	if err := uci(ctx, "commit", "openvpn"); err != nil {
		return iface, err
	}
	if _, err := commandRunner(ctx, ovpnInit, "start", iface); err != nil {
		return iface, fmt.Errorf("start openvpn: %w", err)
	}

	// Stays under the API's 30s write timeout.
	timeout := d.ConnectTimeout
	if timeout == 0 {
		timeout = 20 * time.Second
	}
	deadline := time.Now().Add(timeout)
	for {
		if st, serr := d.Status(ctx, iface); serr == nil && st.Up {
			return iface, nil
		}
		if time.Now().After(deadline) {
			_ = d.Disconnect(ctx, iface)
			return iface, fmt.Errorf("OpenVPN did not connect within %s: check `logread -e openvpn` on the router", timeout)
		}
		select {
		case <-ctx.Done():
			return iface, ctx.Err()
		case <-time.After(time.Second):
		}
	}
}

// Disconnect stops OpenVPN and keeps the interface so policies fail closed.
func (d *OVPNDriver) Disconnect(ctx context.Context, iface string) error {
	if err := uci(ctx, "set", "openvpn."+iface+".enabled=0"); err != nil {
		return err
	}
	if err := uci(ctx, "commit", "openvpn"); err != nil {
		return err
	}
	_, err := commandRunner(ctx, ovpnInit, "stop", iface)
	return err
}

// RemoveConfig stops the tunnel and removes everything Prepare wrote.
func (d *OVPNDriver) RemoveConfig(ctx context.Context, iface string) error {
	_, _ = commandRunner(ctx, ovpnInit, "stop", iface)
	removeFirewallZone(ctx, iface)
	_ = uci(ctx, "delete", "openvpn."+iface)
	_ = uci(ctx, "commit", "openvpn")
	_ = uci(ctx, "delete", "network."+iface)
	if err := uci(ctx, "commit", "network"); err != nil {
		return err
	}
	_ = os.Remove(d.confPath(iface))
	_ = os.Remove(d.authPath(iface))
	_, err := commandRunner(ctx, "/etc/init.d/network", "reload")
	return err
}

// Status reports up once the tun device exists and has an IPv4 address.
func (d *OVPNDriver) Status(ctx context.Context, iface string) (Status, error) {
	st := Status{Interface: iface}
	out, err := commandRunner(ctx, "ip", "-4", "addr", "show", "dev", deviceName(iface))
	if err != nil {
		return st, nil // no device means down
	}
	st.Up = strings.Contains(out, "inet ")
	return st, nil
}

// Statistics reads the device byte counters. OpenVPN has no handshake time.
func (d *OVPNDriver) Statistics(_ context.Context, iface string) ([]PeerStats, error) {
	read := func(name string) int64 {
		raw, err := os.ReadFile(filepath.Join(d.SysDir, deviceName(iface), "statistics", name))
		if err != nil {
			return 0
		}
		v, _ := strconv.ParseInt(strings.TrimSpace(string(raw)), 10, 64)
		return v
	}
	return []PeerStats{{ReceiveBytes: read("rx_bytes"), TransmitBytes: read("tx_bytes")}}, nil
}

var _ Driver = (*OVPNDriver)(nil)
