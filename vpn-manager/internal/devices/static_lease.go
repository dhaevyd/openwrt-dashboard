package devices

import (
	"context"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// StaticLease is one dnsmasq static DHCP binding.
type StaticLease struct {
	MAC      string `json:"mac"`
	IP       string `json:"ip"`
	Hostname string `json:"hostname"`
}

// allowedSubnet is the only subnet static lease IPs may fall in.
var allowedSubnet = func() *net.IPNet {
	_, n, _ := net.ParseCIDR("192.168.2.0/24")
	return n
}()

// ValidateLeases returns an error if any lease fails the safety rules:
//   - hostname: non-empty, no spaces, no underscores
//   - IP: must be in 192.168.2.0/24
//   - no two leases share an IP
//   - no two leases share a MAC
func ValidateLeases(leases []StaticLease) error {
	seenIP := map[string]bool{}
	seenMAC := map[string]bool{}
	for i, l := range leases {
		if l.Hostname == "" || len(l.Hostname) > 63 {
			return fmt.Errorf("lease %d: hostname is required", i)
		}
		for _, r := range l.Hostname {
			if !((r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-') {
				return fmt.Errorf("lease %d (%s): hostname may only contain letters, digits and hyphens", i, l.Hostname)
			}
		}
		ip := net.ParseIP(l.IP)
		if ip == nil {
			return fmt.Errorf("lease %d (%s): invalid IP %q", i, l.Hostname, l.IP)
		}
		if !allowedSubnet.Contains(ip) {
			return fmt.Errorf("lease %d (%s): IP %s is not in 192.168.2.0/24", i, l.Hostname, l.IP)
		}
		hw, err := net.ParseMAC(strings.TrimSpace(l.MAC))
		if err != nil || len(hw) != 6 {
			return fmt.Errorf("lease %d (%s): invalid MAC %q", i, l.Hostname, l.MAC)
		}
		mac := strings.ToLower(hw.String())
		key := ip.String()
		if seenIP[key] {
			return fmt.Errorf("lease %d (%s): duplicate IP %s", i, l.Hostname, key)
		}
		seenIP[key] = true
		if seenMAC[mac] {
			return fmt.Errorf("lease %d (%s): duplicate MAC %s", i, l.Hostname, mac)
		}
		seenMAC[mac] = true
	}
	return nil
}

// WriteStaticLeases validates leases, backs up /etc/config/dhcp, writes the new
// leases via UCI, reloads dnsmasq, then runs a health check. If the health
// check fails the backup is restored and dnsmasq is reloaded again.
func WriteStaticLeases(ctx context.Context, leases []StaticLease, backupDir string) error {
	if err := ValidateLeases(leases); err != nil {
		return fmt.Errorf("validation: %w", err)
	}

	backup, err := snapshotDHCP(backupDir)
	if err != nil {
		return fmt.Errorf("backup dhcp config: %w", err)
	}

	if err := applyLeases(ctx, leases); err != nil {
		_ = restoreDHCP(ctx, backup)
		return fmt.Errorf("apply leases: %w", err)
	}

	if err := healthCheck(ctx); err != nil {
		if backup != "" {
			if rerr := restoreDHCP(ctx, backup); rerr != nil {
				return fmt.Errorf("health check failed (%w); rollback also failed: %v", err, rerr)
			}
		}
		return fmt.Errorf("health check failed, rolled back: %w", err)
	}

	return nil
}

// applyLeases removes all existing vpnmanager-owned static leases from UCI and
// writes the new set, then reloads dnsmasq.
func applyLeases(ctx context.Context, leases []StaticLease) error {
	// Remove old vpnmanager leases: find sections with a matching tag.
	// We tag each section with option comment 'vpnmanager' so we can identify them.
	out, _ := commandRunner(ctx, "uci", "show", "dhcp")
	for _, line := range strings.Split(string(out), "\n") {
		// Look for: dhcp.<section>.comment='vpnmanager'
		if !strings.Contains(line, ".comment='vpnmanager'") {
			continue
		}
		parts := strings.SplitN(line, ".", 3)
		if len(parts) < 2 {
			continue
		}
		section := "dhcp." + parts[1]
		_, _ = commandRunner(ctx, "uci", "delete", section)
	}

	// Add new leases.
	for _, l := range leases {
		mac := strings.ToLower(strings.TrimSpace(l.MAC))
		section, err := commandRunner(ctx, "uci", "add", "dhcp", "host")
		if err != nil {
			return fmt.Errorf("uci add host: %w", err)
		}
		sectionName := "dhcp.@host[-1]"
		_ = section // uci prints the anon section name but we reference by @host[-1]
		cmds := [][]string{
			{"uci", "set", sectionName + ".mac=" + mac},
			{"uci", "set", sectionName + ".ip=" + l.IP},
			{"uci", "set", sectionName + ".name=" + l.Hostname},
			{"uci", "set", sectionName + ".comment=vpnmanager"},
		}
		for _, c := range cmds {
			if _, err := commandRunner(ctx, c[0], c[1:]...); err != nil {
				return fmt.Errorf("uci set lease field: %w", err)
			}
		}
	}

	if _, err := commandRunner(ctx, "uci", "commit", "dhcp"); err != nil {
		return fmt.Errorf("uci commit dhcp: %w", err)
	}

	// Reload dnsmasq; allow up to 10 s for it to come back.
	reloadCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if _, err := commandRunner(reloadCtx, "/etc/init.d/dnsmasq", "reload"); err != nil {
		return fmt.Errorf("dnsmasq reload: %w", err)
	}
	return nil
}

// snapshotDHCP copies /etc/config/dhcp to backupDir and returns the backup path.
func snapshotDHCP(backupDir string) (string, error) {
	raw, err := os.ReadFile("/etc/config/dhcp")
	if err != nil {
		if os.IsNotExist(err) {
			return "", nil
		}
		return "", err
	}
	if err := os.MkdirAll(backupDir, 0o750); err != nil {
		return "", err
	}
	name := filepath.Join(backupDir, fmt.Sprintf("dhcp-%s.conf", time.Now().UTC().Format("20060102T150405Z")))
	if err := os.WriteFile(name, raw, 0o600); err != nil {
		return "", err
	}
	return name, nil
}

// restoreDHCP writes the backup file back to /etc/config/dhcp and reloads dnsmasq.
func restoreDHCP(ctx context.Context, backupPath string) error {
	if backupPath == "" {
		return nil
	}
	raw, err := os.ReadFile(backupPath)
	if err != nil {
		return err
	}
	if err := os.WriteFile("/etc/config/dhcp", raw, 0o600); err != nil {
		return err
	}
	_, _ = commandRunner(ctx, "/etc/init.d/dnsmasq", "reload")
	return nil
}

// healthCheck confirms the router can reach the internet and that dnsmasq is running.
// It retries for up to 15 seconds to give dnsmasq time to restart.
func healthCheck(ctx context.Context) error {
	deadline := time.Now().Add(15 * time.Second)
	for {
		pingErr := checkPing(ctx)
		dnsErr := checkDnsmasq(ctx)
		if pingErr == nil && dnsErr == nil {
			return nil
		}
		if time.Now().After(deadline) {
			if pingErr != nil {
				return fmt.Errorf("ping check: %w", pingErr)
			}
			return fmt.Errorf("dnsmasq check: %w", dnsErr)
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
}

func checkPing(ctx context.Context) error {
	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	_, err := commandRunner(pingCtx, "ping", "-c", "1", "-W", "3", "8.8.8.8")
	if err != nil {
		return fmt.Errorf("cannot ping 8.8.8.8: %w", err)
	}
	return nil
}

func checkDnsmasq(ctx context.Context) error {
	checkCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	out, err := commandRunner(checkCtx, "/etc/init.d/dnsmasq", "status")
	if err != nil || !strings.Contains(string(out), "running") {
		return fmt.Errorf("dnsmasq not running")
	}
	return nil
}

// ReadStaticLeases returns the vpnmanager-owned static leases currently in UCI.
func ReadStaticLeases(ctx context.Context) ([]StaticLease, error) {
	out, err := commandRunner(ctx, "uci", "show", "dhcp")
	if err != nil {
		return nil, fmt.Errorf("uci show dhcp: %w", err)
	}

	// Parse sections that have comment='vpnmanager'.
	// Lines look like: dhcp.@host[0].mac='aa:bb:cc:dd:ee:ff'
	type raw struct {
		mac, ip, name string
	}
	sections := map[string]*raw{}
	tagged := map[string]bool{}
	for _, line := range strings.Split(string(out), "\n") {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, "dhcp.@host[") {
			continue
		}
		parts := strings.SplitN(line, ".", 3)
		if len(parts) < 3 {
			continue
		}
		key := parts[1]
		rest := parts[2]
		val := strings.TrimPrefix(strings.SplitN(rest, "=", 2)[1], "'")
		val = strings.TrimSuffix(val, "'")
		field := strings.SplitN(rest, "=", 2)[0]

		if _, ok := sections[key]; !ok {
			sections[key] = &raw{}
		}
		switch field {
		case "mac":
			sections[key].mac = val
		case "ip":
			sections[key].ip = val
		case "name":
			sections[key].name = val
		case "comment":
			if val == "vpnmanager" {
				tagged[key] = true
			}
		}
	}

	var leases []StaticLease
	for key, r := range sections {
		if !tagged[key] {
			continue
		}
		leases = append(leases, StaticLease{MAC: r.mac, IP: r.ip, Hostname: r.name})
	}
	return leases, nil
}
