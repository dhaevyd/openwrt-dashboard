// Package openvpn validates uploaded .ovpn client profiles against a strict allowlist.
package openvpn

import (
	"fmt"
	"net"
	"strings"
)

// Config is a validated OpenVPN client profile.
type Config struct {
	Body      string   `json:"body"`
	Remotes   []string `json:"remotes"`
	Username  string   `json:"username,omitempty"`
	Password  string   `json:"password,omitempty"`
	NeedsAuth bool     `json:"needs_auth,omitempty"`
}

const maxLine = 254

var allowed = words(`client tls-client pull proto remote remote-random remote-random-hostname
	resolv-retry nobind float connect-retry connect-retry-max connect-timeout server-poll-timeout
	auth cipher data-ciphers data-ciphers-fallback ncp-ciphers auth-nocache auth-retry
	remote-cert-tls remote-cert-ku remote-cert-eku verify-x509-name ns-cert-type
	tls-version-min tls-version-max tls-cipher tls-ciphersuites tls-groups tls-cert-profile
	key-direction compress comp-lzo allow-compression tun-mtu tun-mtu-extra link-mtu fragment
	mssfix sndbuf rcvbuf ping ping-restart ping-exit keepalive inactive explicit-exit-notify
	reneg-sec reneg-bytes reneg-pkts hand-window tran-window mute mute-replay-warnings verb
	replay-window push-peer-info fast-io`)

var managed = words(`dev dev-type dev-node redirect-gateway redirect-private route route-ipv6
	route-gateway route-metric route-delay route-nopull dhcp-option block-outside-dns
	register-dns persist-tun persist-key user group daemon log log-append status writepid
	nice auth-user-pass pull-filter ignore-unknown-option service windows-driver`)

var inlineTags = words(`ca cert key tls-auth tls-crypt tls-crypt-v2 pkcs12 extra-certs
	auth-user-pass connection`)

var inConnection = words(`remote proto nobind connect-retry connect-retry-max connect-timeout
	float explicit-exit-notify fragment mssfix tun-mtu`)

var fileDirectives = words(`ca cert key tls-auth tls-crypt tls-crypt-v2 pkcs12 extra-certs`)

func words(s string) map[string]bool {
	out := map[string]bool{}
	for _, w := range strings.Fields(s) {
		out[w] = true
	}
	return out
}

// Looks reports whether text appears to be an OpenVPN client profile.
func Looks(text string) bool {
	for _, line := range strings.Split(text, "\n") {
		f := strings.Fields(strings.TrimPrefix(line, "\uFEFF"))
		if len(f) == 0 {
			continue
		}
		switch strings.TrimPrefix(f[0], "--") {
		case "client", "remote", "<connection>":
			return true
		}
	}
	return false
}

// Parse validates text and returns the sanitized profile.
func Parse(text string) (Config, error) {
	var (
		cfg                      Config
		out                      strings.Builder
		block                    string
		blockLines               []string
		isClient, hasCA, askAuth bool
	)

	text = strings.TrimPrefix(text, "\uFEFF")
	if strings.ContainsRune(text, 0) {
		return cfg, fmt.Errorf("profile contains a NUL byte")
	}

	for n, raw := range strings.Split(text, "\n") {
		raw = strings.TrimRight(raw, "\r")
		if len(raw) > maxLine {
			return cfg, fmt.Errorf("line %d is longer than %d characters", n+1, maxLine)
		}
		if strings.ContainsRune(raw, '\r') {
			return cfg, fmt.Errorf("line %d has a stray carriage return", n+1)
		}
		line := strings.TrimSpace(raw)
		isData := block != "" && block != "connection"

		if block != "" && strings.HasPrefix(strings.TrimLeft(raw, " \t\v\f"), "</"+block+">") {
			if block == "auth-user-pass" {
				if len(blockLines) < 2 {
					return cfg, fmt.Errorf("<auth-user-pass> needs a username and a password line")
				}
				cfg.Username, cfg.Password = blockLines[0], blockLines[1]
			} else {
				out.WriteString("</" + block + ">\n")
			}
			block = ""
			continue
		}
		if isData {
			if block == "auth-user-pass" {
				blockLines = append(blockLines, line)
			} else {
				out.WriteString(raw + "\n")
			}
			continue
		}
		if line == "" || line[0] == '#' || line[0] == ';' {
			continue
		}

		if strings.HasPrefix(line, "<") {
			tag := strings.TrimSuffix(strings.TrimPrefix(line, "<"), ">")
			if block != "" || line != "<"+tag+">" || !inlineTags[tag] {
				return cfg, fmt.Errorf("line %d: unsupported block %q", n+1, line)
			}
			block, blockLines = tag, nil
			switch tag {
			case "ca", "pkcs12":
				hasCA = true
			case "auth-user-pass":
				askAuth = true
				continue
			}
			out.WriteString("<" + tag + ">\n")
			continue
		}

		fields := strings.Fields(line)
		name := strings.TrimPrefix(fields[0], "--")

		if block == "connection" {
			if !inConnection[name] {
				return cfg, fmt.Errorf("line %d: %q is not allowed inside <connection>", n+1, name)
			}
		} else {
			switch {
			case name == "auth-user-pass":
				askAuth = true
				continue
			case fileDirectives[name]:
				if len(fields) >= 2 && fields[1] == "[inline]" {
					if len(fields) == 3 && (fields[2] == "0" || fields[2] == "1") {
						out.WriteString("key-direction " + fields[2] + "\n")
					}
					continue
				}
				return cfg, fmt.Errorf("line %d: %q points to a separate file; paste it inline as <%s>…</%s>", n+1, name, name, name)
			case managed[name]:
				continue
			case !allowed[name]:
				return cfg, fmt.Errorf("line %d: directive %q is not allowed", n+1, name)
			}
		}

		if name == "client" || name == "tls-client" {
			isClient = true
		}
		if name == "remote" {
			if len(fields) < 2 {
				return cfg, fmt.Errorf("line %d: remote needs a host", n+1)
			}
			port := "1194"
			if len(fields) > 2 {
				port = fields[2]
			}
			cfg.Remotes = append(cfg.Remotes, net.JoinHostPort(fields[1], port))
		}
		out.WriteString(name)
		if len(fields) > 1 {
			out.WriteString(" " + strings.Join(fields[1:], " "))
		}
		out.WriteString("\n")
	}

	switch {
	case block != "":
		return cfg, fmt.Errorf("<%s> block is not closed", block)
	case !isClient:
		return cfg, fmt.Errorf(`not a client profile (no "client" line)`)
	case len(cfg.Remotes) == 0:
		return cfg, fmt.Errorf("no remote server in profile")
	case !hasCA:
		return cfg, fmt.Errorf("no inline <ca> certificate in profile")
	}
	cfg.NeedsAuth = askAuth && cfg.Username == ""
	cfg.Body = out.String()
	return cfg, nil
}

// UsesAuth reports whether the tunnel needs a credentials file.
func (c Config) UsesAuth() bool { return c.NeedsAuth || c.Username != "" }

// Validate checks completeness.
func (c Config) Validate() error {
	if c.Body == "" {
		return fmt.Errorf("empty OpenVPN profile")
	}
	if c.UsesAuth() && (c.Username == "" || c.Password == "") {
		return fmt.Errorf("this profile needs a username and password")
	}
	if strings.ContainsAny(c.Username+c.Password, "\r\n\x00") {
		return fmt.Errorf("username and password cannot contain line breaks")
	}
	return nil
}

// Render returns the .ovpn config written to the router.
func (c Config) Render(device, authFile string) string {
	var b strings.Builder
	b.WriteString("# Managed by vpn-manager — do not edit by hand.\n")
	b.WriteString(c.Body)
	b.WriteString("dev " + device + "\n")
	b.WriteString("dev-type tun\n")
	b.WriteString("persist-tun\n")
	b.WriteString("route-nopull\n")
	b.WriteString("pull-filter ignore \"redirect-gateway\"\n")
	if c.UsesAuth() {
		b.WriteString("auth-user-pass " + authFile + "\n")
		b.WriteString("auth-nocache\n")
	}
	return b.String()
}
