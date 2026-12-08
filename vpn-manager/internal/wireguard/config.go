// Package wireguard parses and validates WireGuard configuration profiles.
package wireguard

import (
	"fmt"
	"net"
	"strconv"
	"strings"

	"golang.zx2c4.com/wireguard/wgctrl/wgtypes"
)

// Config is a validated wg-quick style configuration.
type Config struct {
	PrivateKey string
	Addresses  []string
	DNS        []string
	ListenPort int
	MTU        int
	Peers      []Peer
}

// Peer is one remote peer.
type Peer struct {
	PublicKey           string
	PresharedKey        string
	Endpoint            string
	AllowedIPs          []string
	PersistentKeepalive int
}

// Parse reads a wg-quick style .conf and validates every field.
func Parse(text string) (Config, error) {
	var (
		cfg     Config
		section string
		peer    *Peer
	)

	for i, rawLine := range strings.Split(text, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" || strings.HasPrefix(line, "#") || strings.HasPrefix(line, ";") {
			continue
		}
		if strings.HasPrefix(line, "[") {
			name := strings.ToLower(strings.Trim(line, "[]"))
			switch name {
			case "interface":
				section = "interface"
			case "peer":
				section = "peer"
				cfg.Peers = append(cfg.Peers, Peer{})
				peer = &cfg.Peers[len(cfg.Peers)-1]
			default:
				return cfg, fmt.Errorf("line %d: unknown section %q", i+1, name)
			}
			continue
		}

		key, value, ok := strings.Cut(line, "=")
		if !ok {
			return cfg, fmt.Errorf("line %d: expected key = value, got %q", i+1, line)
		}
		key = strings.ToLower(strings.TrimSpace(key))
		value = strings.TrimSpace(value)

		switch section {
		case "interface":
			switch key {
			case "privatekey":
				cfg.PrivateKey = value
			case "address":
				cfg.Addresses = append(cfg.Addresses, splitList(value)...)
			case "dns":
				cfg.DNS = append(cfg.DNS, splitList(value)...)
			case "listenport":
				port, err := strconv.Atoi(value)
				if err != nil || port < 1 || port > 65535 {
					return cfg, fmt.Errorf("line %d: invalid ListenPort %q", i+1, value)
				}
				cfg.ListenPort = port
			case "mtu":
				mtu, err := strconv.Atoi(value)
				if err != nil || mtu < 576 || mtu > 1500 {
					return cfg, fmt.Errorf("line %d: invalid MTU %q", i+1, value)
				}
				cfg.MTU = mtu
			default:
				return cfg, fmt.Errorf("line %d: unsupported Interface option %q", i+1, key)
			}
		case "peer":
			if peer == nil {
				return cfg, fmt.Errorf("line %d: option %q outside a [Peer] section", i+1, key)
			}
			switch key {
			case "publickey":
				peer.PublicKey = value
			case "presharedkey":
				peer.PresharedKey = value
			case "endpoint":
				peer.Endpoint = value
			case "allowedips":
				peer.AllowedIPs = append(peer.AllowedIPs, splitList(value)...)
			case "persistentkeepalive":
				if strings.EqualFold(value, "off") {
					peer.PersistentKeepalive = 0
					break
				}
				ka, err := strconv.Atoi(value)
				if err != nil || ka < 0 || ka > 65535 {
					return cfg, fmt.Errorf("line %d: invalid PersistentKeepalive %q", i+1, value)
				}
				peer.PersistentKeepalive = ka
			default:
				return cfg, fmt.Errorf("line %d: unsupported Peer option %q", i+1, key)
			}
		default:
			return cfg, fmt.Errorf("line %d: option %q before any section", i+1, key)
		}
	}

	if err := cfg.Validate(); err != nil {
		return cfg, err
	}
	return cfg, nil
}

// Validate checks keys, addresses and endpoints.
func (c Config) Validate() error {
	if c.PrivateKey == "" {
		return fmt.Errorf("missing Interface PrivateKey")
	}
	priv, err := wgtypes.ParseKey(c.PrivateKey)
	if err != nil {
		return fmt.Errorf("invalid PrivateKey: %w", err)
	}
	if priv == (wgtypes.Key{}) {
		return fmt.Errorf("PrivateKey must not be all zeroes")
	}

	if len(c.Addresses) == 0 {
		return fmt.Errorf("missing Interface Address")
	}
	for _, a := range c.Addresses {
		if _, _, err := net.ParseCIDR(a); err != nil {
			return fmt.Errorf("invalid Address %q: %w", a, err)
		}
	}
	for _, d := range c.DNS {
		if net.ParseIP(d) == nil {
			return fmt.Errorf("invalid DNS server %q", d)
		}
	}
	if c.MTU != 0 && (c.MTU < 576 || c.MTU > 1500) {
		return fmt.Errorf("MTU %d out of range 576-1500", c.MTU)
	}

	if len(c.Peers) == 0 {
		return fmt.Errorf("at least one [Peer] is required")
	}
	seen := map[string]bool{}
	for i, p := range c.Peers {
		if p.PublicKey == "" {
			return fmt.Errorf("peer %d: missing PublicKey", i+1)
		}
		pub, err := wgtypes.ParseKey(p.PublicKey)
		if err != nil {
			return fmt.Errorf("peer %d: invalid PublicKey: %w", i+1, err)
		}
		if pub == priv.PublicKey() {
			return fmt.Errorf("peer %d: PublicKey equals this interface's own key", i+1)
		}
		if seen[p.PublicKey] {
			return fmt.Errorf("peer %d: duplicate PublicKey", i+1)
		}
		seen[p.PublicKey] = true

		if p.PresharedKey != "" {
			if _, err := wgtypes.ParseKey(p.PresharedKey); err != nil {
				return fmt.Errorf("peer %d: invalid PresharedKey: %w", i+1, err)
			}
		}
		if len(p.AllowedIPs) == 0 {
			return fmt.Errorf("peer %d: missing AllowedIPs", i+1)
		}
		for _, a := range p.AllowedIPs {
			if _, _, err := net.ParseCIDR(a); err != nil {
				return fmt.Errorf("peer %d: invalid AllowedIP %q: %w", i+1, a, err)
			}
		}
		if p.Endpoint != "" {
			host, port, err := net.SplitHostPort(p.Endpoint)
			if err != nil {
				return fmt.Errorf("peer %d: invalid Endpoint %q: %w", i+1, p.Endpoint, err)
			}
			if host == "" {
				return fmt.Errorf("peer %d: Endpoint host missing", i+1)
			}
			if n, err := strconv.Atoi(port); err != nil || n < 1 || n > 65535 {
				return fmt.Errorf("peer %d: invalid Endpoint port %q", i+1, port)
			}
		}
	}
	return nil
}

// PublicKey derives the interface public key from the private key.
func (c Config) PublicKey() string {
	priv, err := wgtypes.ParseKey(c.PrivateKey)
	if err != nil {
		return ""
	}
	return priv.PublicKey().String()
}

// Redacted returns a copy safe to hand to API clients: no private or
// preshared keys, endpoints kept (they are not secret).
func (c Config) Redacted() Config {
	out := c
	out.PrivateKey = ""
	out.Addresses = append([]string(nil), c.Addresses...)
	out.DNS = append([]string(nil), c.DNS...)
	out.Peers = make([]Peer, len(c.Peers))
	for i, p := range c.Peers {
		p.PresharedKey = ""
		p.AllowedIPs = append([]string(nil), p.AllowedIPs...)
		out.Peers[i] = p
	}
	return out
}

func splitList(v string) []string {
	fields := strings.FieldsFunc(v, func(r rune) bool { return r == ',' || r == ' ' || r == '\t' })
	out := make([]string, 0, len(fields))
	for _, f := range fields {
		if f != "" {
			out = append(out, f)
		}
	}
	return out
}
