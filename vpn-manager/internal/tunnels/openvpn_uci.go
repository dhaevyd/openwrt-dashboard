package tunnels

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const openvpnConfigDir = "/etc/openvpn"

// OVPNDriver manages OpenVPN tunnels through OpenWrt's UCI openvpn + netifd stack.
type OVPNDriver struct {
	ConfigDir      string
	ConnectTimeout time.Duration
}

func (d *OVPNDriver) dir() string {
	if d.ConfigDir != "" {
		return d.ConfigDir
	}
	return openvpnConfigDir
}

func (d *OVPNDriver) Protocol() string { return "openvpn" }

func (d *OVPNDriver) Validate(p Profile) error {
	return p.OVPN.Validate()
}

func (d *OVPNDriver) Prepare(ctx context.Context, p Profile) (string, error) {
	iface := InterfaceName(p.Name)
	if iface == "" {
		return "", fmt.Errorf("profile %s: cannot derive interface name from name %q", p.ID, p.Name)
	}

	if err := os.MkdirAll(d.dir(), 0o750); err != nil {
		return "", fmt.Errorf("create %s: %w", d.dir(), err)
	}

	ovpnPath := filepath.Join(d.dir(), iface+".ovpn")
	authPath := filepath.Join(d.dir(), iface+".auth")

	if p.OVPN.UsesAuth() {
		creds := p.OVPN.Username + "\n" + p.OVPN.Password + "\n"
		if err := os.WriteFile(authPath, []byte(creds), 0o600); err != nil {
			return "", fmt.Errorf("write %s: %w", authPath, err)
		}
	} else {
		_ = os.Remove(authPath)
	}

	rendered := p.OVPN.Render(iface, authPath)
	if err := os.WriteFile(ovpnPath, []byte(rendered), 0o600); err != nil {
		return "", fmt.Errorf("write %s: %w", ovpnPath, err)
	}

	// OpenVPN UCI section (disabled until Connect).
	_, _ = commandRunner(ctx, "uci", "-q", "delete", "openvpn."+iface)
	if _, err := commandRunner(ctx, "uci", "set", "openvpn."+iface+"=openvpn"); err != nil {
		return "", err
	}
	if _, err := commandRunner(ctx, "uci", "set", "openvpn."+iface+".enabled=0"); err != nil {
		return "", err
	}
	if _, err := commandRunner(ctx, "uci", "set", "openvpn."+iface+".config="+ovpnPath); err != nil {
		return "", err
	}
	if _, err := commandRunner(ctx, "uci", "commit", "openvpn"); err != nil {
		return "", err
	}

	// Unmanaged netifd interface so pbr & firewall zones resolve it cleanly.
	_, _ = commandRunner(ctx, "uci", "-q", "delete", "network."+iface)
	if _, err := commandRunner(ctx, "uci", "set", "network."+iface+"=interface"); err != nil {
		return "", err
	}
	if _, err := commandRunner(ctx, "uci", "set", "network."+iface+".proto=none"); err != nil {
		return "", err
	}
	if _, err := commandRunner(ctx, "uci", "set", "network."+iface+".device="+iface); err != nil {
		return "", err
	}
	if _, err := commandRunner(ctx, "uci", "commit", "network"); err != nil {
		return "", err
	}
	if err := ensureFirewallZone(ctx, iface); err != nil {
		return "", err
	}
	_, _ = commandRunner(ctx, "/etc/init.d/network", "reload")
	return iface, nil
}

func (d *OVPNDriver) Connect(ctx context.Context, p Profile) (string, error) {
	iface, err := d.Prepare(ctx, p)
	if err != nil {
		return "", err
	}
	if _, err := commandRunner(ctx, "uci", "set", "openvpn."+iface+".enabled=1"); err != nil {
		return "", err
	}
	if _, err := commandRunner(ctx, "uci", "commit", "openvpn"); err != nil {
		return "", err
	}
	if _, err := commandRunner(ctx, "/etc/init.d/openvpn", "restart"); err != nil {
		return "", fmt.Errorf("start openvpn: %w", err)
	}
	_, _ = commandRunner(ctx, "ifup", iface)

	timeout := d.ConnectTimeout
	if timeout == 0 {
		timeout = 20 * time.Second
	}
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		st, serr := d.Status(ctx, iface)
		if serr == nil && st.Up {
			return iface, nil
		}
		select {
		case <-ctx.Done():
			return iface, ctx.Err()
		case <-time.After(1 * time.Second):
		}
	}
	return iface, fmt.Errorf("openvpn interface %s did not come up within %s", iface, timeout)
}

func (d *OVPNDriver) Disconnect(ctx context.Context, iface string) error {
	_, _ = commandRunner(ctx, "uci", "-q", "set", "openvpn."+iface+".enabled=0")
	_, _ = commandRunner(ctx, "uci", "-q", "commit", "openvpn")
	_, _ = commandRunner(ctx, "/etc/init.d/openvpn", "restart")
	_, _ = commandRunner(ctx, "ifdown", iface)
	return nil
}

func (d *OVPNDriver) RemoveConfig(ctx context.Context, iface string) error {
	_ = d.Disconnect(ctx, iface)
	_, _ = commandRunner(ctx, "uci", "-q", "delete", "openvpn."+iface)
	_, _ = commandRunner(ctx, "uci", "-q", "commit", "openvpn")
	_, _ = commandRunner(ctx, "uci", "-q", "delete", "network."+iface)
	_, _ = commandRunner(ctx, "uci", "-q", "commit", "network")
	_ = os.Remove(filepath.Join(d.dir(), iface+".ovpn"))
	_ = os.Remove(filepath.Join(d.dir(), iface+".auth"))
	removeFirewallZone(ctx, iface)
	_, _ = commandRunner(ctx, "/etc/init.d/network", "reload")
	return nil
}

func (d *OVPNDriver) Status(ctx context.Context, iface string) (Status, error) {
	out, err := commandRunner(ctx, "ubus", "call", "network.interface."+iface, "status")
	if err != nil {
		return Status{Interface: iface, Up: false}, nil
	}
	var raw struct {
		Up     bool  `json:"up"`
		Uptime int64 `json:"uptime"`
	}
	if jerr := json.Unmarshal([]byte(out), &raw); jerr != nil {
		return Status{Interface: iface, Up: false}, nil
	}
	// Verify tun device actually exists in kernel.
	if raw.Up {
		if _, lerr := commandRunner(ctx, "ip", "link", "show", iface); lerr != nil {
			raw.Up = false
		}
	}
	return Status{Interface: iface, Up: raw.Up, Uptime: raw.Uptime}, nil
}

func (d *OVPNDriver) Statistics(ctx context.Context, iface string) ([]PeerStats, error) {
	out, err := commandRunner(ctx, "cat", "/sys/class/net/"+iface+"/statistics/rx_bytes")
	if err != nil {
		return nil, nil
	}
	txOut, _ := commandRunner(ctx, "cat", "/sys/class/net/"+iface+"/statistics/tx_bytes")
	var rx, tx int64
	_, _ = fmt.Sscanf(strings.TrimSpace(out), "%d", &rx)
	_, _ = fmt.Sscanf(strings.TrimSpace(txOut), "%d", &tx)
	return []PeerStats{{ReceiveBytes: rx, TransmitBytes: tx}}, nil
}
