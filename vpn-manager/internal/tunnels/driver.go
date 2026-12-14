// Package tunnels owns the tunnel drivers and the single connection manager
// that serialises every interface-changing operation.
package tunnels

import (
	"context"

	"github.com/dhaevyd/vpn-manager/internal/openvpn"
	"github.com/dhaevyd/vpn-manager/internal/wireguard"
)

// Profile is a decrypted, validated tunnel profile handed to a driver.
type Profile struct {
	ID       string
	Name     string
	Protocol string
	WG       wireguard.Config // set when Protocol is wireguard
	OVPN     openvpn.Config   // set when Protocol is openvpn
}

// Status is the live state of one tunnel interface.
type Status struct {
	Interface string `json:"interface"`
	Up        bool   `json:"up"`
	Uptime    int64  `json:"uptime_seconds,omitempty"`
	Error     string `json:"error,omitempty"`
}

// PeerStats is runtime information straight from the kernel.
type PeerStats struct {
	PublicKey       string   `json:"public_key"`
	Endpoint        string   `json:"endpoint,omitempty"`
	AllowedIPs      []string `json:"allowed_ips,omitempty"`
	LatestHandshake int64    `json:"latest_handshake_epoch"`
	ReceiveBytes    int64    `json:"receive_bytes"`
	TransmitBytes   int64    `json:"transmit_bytes"`
}

// Driver is the protocol-agnostic tunnel engine contract.
type Driver interface {
	Protocol() string
	Validate(p Profile) error
	Prepare(ctx context.Context, p Profile) (iface string, err error)
	Connect(ctx context.Context, p Profile) (iface string, err error)
	// Disconnect brings the tunnel down but keeps its configuration, so policy
	// routing can still resolve the interface and fail closed.
	Disconnect(ctx context.Context, iface string) error
	// RemoveConfig removes the interface configuration entirely (profile delete).
	RemoveConfig(ctx context.Context, iface string) error
	Status(ctx context.Context, iface string) (Status, error)
	Statistics(ctx context.Context, iface string) ([]PeerStats, error)
}
