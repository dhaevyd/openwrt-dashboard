// Package providers describes what each VPN provider adapter can do.
//
// Adapters never touch networking or credentials: they only translate
// provider-specific tasks (login, config generation, server discovery) and the
// core service keeps ownership of tunnels and secrets.
package providers

// Capabilities advertises optional provider features to the dashboard.
type Capabilities struct {
	Login             bool `json:"login"`
	ConfigImport      bool `json:"config_import"`
	ServerDiscovery   bool `json:"server_discovery"`
	ConfigGeneration  bool `json:"config_generation"`
	CredentialRefresh bool `json:"credential_refresh"`
}

// Provider is one adapter.
type Provider interface {
	Name() string
	Description() string
	// Protocol is the tunnel protocol this adapter produces ("wireguard", "openvpn").
	Protocol() string
	// TunnelReady reports whether the daemon can actually run tunnels from it today.
	TunnelReady() bool
	Capabilities() Capabilities
}

type adapter struct {
	name        string
	description string
	protocol    string
	tunnelReady bool
	caps        Capabilities
}

func (a adapter) Name() string               { return a.name }
func (a adapter) Description() string        { return a.description }
func (a adapter) Protocol() string           { return a.protocol }
func (a adapter) TunnelReady() bool          { return a.tunnelReady }
func (a adapter) Capabilities() Capabilities { return a.caps }

// all is the adapter registry. Order is meaningful only to the dashboard,
// which sorts "Custom" to the end.
var all = []Provider{
	adapter{
		name:        "wireguard",
		description: "Plain WireGuard config you import yourself",
		protocol:    "wireguard",
		tunnelReady: true,
		caps:        Capabilities{ConfigImport: true},
	},
	adapter{
		name:        "openvpn",
		description: "OpenVPN profile (.ovpn) — driver not implemented yet",
		protocol:    "openvpn",
		tunnelReady: false,
		caps:        Capabilities{ConfigImport: true},
	},
	adapter{
		name:        "protonvpn",
		description: "ProtonVPN account — config generation pending",
		protocol:    "wireguard",
		tunnelReady: false,
		caps: Capabilities{
			Login: true, ServerDiscovery: true, ConfigGeneration: true, CredentialRefresh: true,
		},
	},
	adapter{
		name:        "windscribe",
		description: "Windscribe account — config generation pending",
		protocol:    "wireguard",
		tunnelReady: false,
		caps: Capabilities{
			Login: true, ServerDiscovery: true, ConfigGeneration: true, CredentialRefresh: true,
		},
	},
	adapter{
		name:        "custom",
		description: "Anything else — you paste or upload the config",
		protocol:    "wireguard",
		tunnelReady: true,
		caps:        Capabilities{ConfigImport: true},
	},
}

// All returns the registered adapters.
func All() []Provider { return all }

// Find returns the adapter with the given name.
func Find(name string) (Provider, bool) {
	for _, p := range all {
		if p.Name() == name {
			return p, true
		}
	}
	return nil, false
}
