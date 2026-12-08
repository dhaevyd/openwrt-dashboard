// Package devices discovers LAN clients from DHCP leases and the router's
// host hints. MAC addresses are the identity; MAC randomisation is called out
// to the operator because it changes that identity.
package devices

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
)

// Device is one LAN client.
type Device struct {
	MAC      string `json:"mac"`
	Hostname string `json:"hostname,omitempty"`
	IP       string `json:"ip,omitempty"`
	Online   bool   `json:"online"`
	Lease    bool   `json:"has_lease"`
	Static   bool   `json:"static,omitempty"`
}

// commandRunner is a seam for tests.
var commandRunner = func(ctx context.Context, name string, args ...string) ([]byte, error) {
	cmd := execCommandContext(ctx, name, args...)
	return cmd.Output()
}

// Discover merges DHCP leases with host hints.
func Discover(ctx context.Context) ([]Device, error) {
	leases, err := dhcpLeases(ctx)
	if err != nil {
		return nil, err
	}
	hints, _ := hostHints(ctx) // optional: leases are authoritative

	merged := map[string]*Device{}
	for _, l := range leases {
		mac := strings.ToLower(l.MACAddr)
		if mac == "" {
			continue
		}
		merged[mac] = &Device{
			MAC:      mac,
			Hostname: l.Hostname,
			IP:       l.IPAddr,
			Online:   true,
			Lease:    true,
		}
	}
	for mac, h := range hints {
		key := strings.ToLower(mac)
		d, ok := merged[key]
		if !ok {
			d = &Device{MAC: key, Online: len(h.IPAddrs) > 0}
			merged[key] = d
		}
		if d.Hostname == "" {
			d.Hostname = h.Name
		}
		if d.IP == "" && len(h.IPAddrs) > 0 {
			d.IP = h.IPAddrs[0]
		}
		if len(h.IPAddrs) > 0 {
			d.Online = true
		}
	}

	out := make([]Device, 0, len(merged))
	for _, d := range merged {
		out = append(out, *d)
	}
	sortDevices(out)
	return out, nil
}

type lease struct {
	MACAddr  string `json:"macaddr"`
	IPAddr   string `json:"ipaddr"`
	Hostname string `json:"hostname"`
}

func dhcpLeases(ctx context.Context) ([]lease, error) {
	raw, err := commandRunner(ctx, "ubus", "call", "luci-rpc", "getDHCPLeases")
	if err != nil {
		return nil, fmt.Errorf("getDHCPLeases: %w", err)
	}
	var payload struct {
		Leases []lease `json:"dhcp_leases"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, fmt.Errorf("parse leases: %w", err)
	}
	return payload.Leases, nil
}

type hint struct {
	IPAddrs []string `json:"ipaddrs"`
	Name    string   `json:"name"`
}

func hostHints(ctx context.Context) (map[string]hint, error) {
	raw, err := commandRunner(ctx, "ubus", "call", "luci-rpc", "getHostHints")
	if err != nil {
		return nil, err
	}
	var payload map[string]hint
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, err
	}
	return payload, nil
}

func sortDevices(list []Device) {
	for i := 1; i < len(list); i++ {
		for j := i; j > 0; j-- {
			if list[j].Hostname == "" && list[j-1].Hostname != "" {
				list[j], list[j-1] = list[j-1], list[j]
				continue
			}
			if strings.ToLower(list[j].Hostname) < strings.ToLower(list[j-1].Hostname) {
				list[j], list[j-1] = list[j-1], list[j]
				continue
			}
			break
		}
	}
}
