package tunnels

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/dhaevyd/vpn-manager/internal/openvpn"
	"github.com/dhaevyd/vpn-manager/internal/recovery"
	"github.com/dhaevyd/vpn-manager/internal/secret"
	"github.com/dhaevyd/vpn-manager/internal/storage"
	"github.com/dhaevyd/vpn-manager/internal/wireguard"
)

// Manager serialises every tunnel operation: two concurrent changes to the
// same interface or route must never overlap.
type Manager struct {
	store       *storage.Store
	box         *secret.Box
	drivers     map[string]Driver
	log         *slog.Logger
	recoveryDir string
	mu          sync.Mutex
}

// PeerView is a redacted peer for API responses.
type PeerView struct {
	PublicKey           string   `json:"public_key"`
	Endpoint            string   `json:"endpoint,omitempty"`
	AllowedIPs          []string `json:"allowed_ips,omitempty"`
	PersistentKeepalive int      `json:"persistent_keepalive,omitempty"`
	HasPresharedKey     bool     `json:"has_preshared_key"`
}

// ProfileView is the redacted profile representation handed to the dashboard.
type ProfileView struct {
	ID         string     `json:"id"`
	Name       string     `json:"name"`
	Provider   string     `json:"provider"`
	Protocol   string     `json:"protocol"`
	Enabled    bool       `json:"enabled"`
	Interface  string     `json:"interface"`
	Addresses  []string   `json:"addresses"`
	DNS        []string   `json:"dns,omitempty"`
	ListenPort int        `json:"listen_port,omitempty"`
	MTU        int        `json:"mtu,omitempty"`
	PublicKey  string     `json:"public_key,omitempty"`
	Peers      []PeerView `json:"peers"`
	Remotes    []string   `json:"remotes,omitempty"`
	NeedsAuth  bool       `json:"needs_auth,omitempty"`
	CreatedAt  string     `json:"created_at"`
	UpdatedAt  string     `json:"updated_at"`
}

// ConnectionView is the persisted connection state plus live facts.
type ConnectionView struct {
	ID          string      `json:"id"`
	ProfileID   string      `json:"profile_id"`
	Interface   string      `json:"interface"`
	State       string      `json:"state"`
	LastError   string      `json:"last_error,omitempty"`
	ConnectedAt string      `json:"connected_at,omitempty"`
	UpdatedAt   string      `json:"updated_at"`
	Up          bool        `json:"up"`
	Uptime      int64       `json:"uptime_seconds,omitempty"`
	Peers       []PeerStats `json:"peer_stats,omitempty"`
}

// SetRecoveryDir points the manager at the internal-flash directory where the
// last known-good snapshot is kept (used for boot recovery).
func (m *Manager) SetRecoveryDir(dir string) { m.recoveryDir = dir }

// persistRecovery snapshots connections for boot recovery.
func (m *Manager) persistRecovery(ctx context.Context) {
	if m.recoveryDir == "" {
		return
	}
	conns, err := m.store.ListConnections(ctx)
	if err != nil {
		return
	}
	st := recovery.State{}
	for _, c := range conns {
		if c.State == "connected" {
			st.Connections = append(st.Connections, recovery.Conn{ProfileID: c.ProfileID, Interface: c.Iface})
		}
	}
	if err := recovery.Write(m.recoveryDir, st); err != nil {
		m.log.Warn("write recovery state", "err", err.Error())
	}
}

// NewManager wires the manager with the available drivers.
func NewManager(store *storage.Store, box *secret.Box, log *slog.Logger) *Manager {
	m := &Manager{
		store:   store,
		box:     box,
		log:     log,
		drivers: map[string]Driver{},
	}
	m.drivers["wireguard"] = &WGDriver{}
	m.drivers["openvpn"] = &OVPNDriver{}
	return m
}

// DetectProtocol guesses "openvpn" vs "wireguard" from raw config text.
func DetectProtocol(config string) string {
	if openvpn.Looks(config) && !strings.Contains(config, "[Interface]") {
		return "openvpn"
	}
	return "wireguard"
}

// NewProfileInput is the request payload for profile creation.
type NewProfileInput struct {
	Name     string
	Provider string
	Protocol string
	Config   string
	Username string
	Password string
}

// Create parses, validates, encrypts and stores a profile.
func (m *Manager) Create(ctx context.Context, in NewProfileInput) (ProfileView, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return ProfileView{}, fmt.Errorf("name is required")
	}
	protocol := strings.ToLower(strings.TrimSpace(in.Protocol))
	if protocol == "" {
		protocol = DetectProtocol(in.Config)
	}
	driver, ok := m.drivers[protocol]
	if !ok {
		return ProfileView{}, fmt.Errorf("unsupported protocol %q", protocol)
	}
	provider := strings.TrimSpace(in.Provider)
	if provider == "" {
		provider = protocol
	}

	var (
		profile Profile
		payload []byte
		err     error
	)
	switch protocol {
	case "openvpn":
		ovpn, perr := openvpn.Parse(in.Config)
		if perr != nil {
			return ProfileView{}, fmt.Errorf("invalid OpenVPN configuration: %w", perr)
		}
		if strings.TrimSpace(in.Username) != "" {
			ovpn.Username = strings.TrimSpace(in.Username)
		}
		if in.Password != "" {
			ovpn.Password = in.Password
		}
		if ovpn.Username != "" && ovpn.Password != "" {
			ovpn.NeedsAuth = false
		}
		profile = Profile{Name: name, Protocol: protocol, OVPN: ovpn}
		if verr := driver.Validate(profile); verr != nil {
			return ProfileView{}, fmt.Errorf("invalid profile: %w", verr)
		}
		payload, err = json.Marshal(ovpn)
	default:
		cfg, perr := wireguard.Parse(in.Config)
		if perr != nil {
			return ProfileView{}, fmt.Errorf("invalid configuration: %w", perr)
		}
		profile = Profile{Name: name, Protocol: protocol, WG: cfg}
		if verr := driver.Validate(profile); verr != nil {
			return ProfileView{}, fmt.Errorf("invalid profile: %w", verr)
		}
		payload, err = json.Marshal(cfg)
	}
	if err != nil {
		return ProfileView{}, fmt.Errorf("encode profile: %w", err)
	}
	sealed, err := m.box.Seal(payload)
	if err != nil {
		return ProfileView{}, fmt.Errorf("encrypt profile: %w", err)
	}

	id, err := newID()
	if err != nil {
		return ProfileView{}, err
	}

	rec := storage.ProfileRecord{
		ID:        id,
		Name:      name,
		Provider:  provider,
		Protocol:  protocol,
		ConfigEnc: sealed,
		Enabled:   true,
	}
	if err := m.store.CreateProfile(ctx, rec); err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return ProfileView{}, fmt.Errorf("a profile named %q already exists", name)
		}
		return ProfileView{}, err
	}
	_ = m.store.AppendEvent(ctx, "profile.created", fmt.Sprintf(`{"id":%q,"name":%q}`, id, name))

	saved, err := m.store.GetProfile(ctx, id)
	if err != nil {
		return ProfileView{}, err
	}
	view, _, err := m.view(saved)
	return view, err
}

// List returns all profiles, redacted.
func (m *Manager) List(ctx context.Context) ([]ProfileView, error) {
	records, err := m.store.ListProfiles(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]ProfileView, 0, len(records))
	for _, rec := range records {
		view, _, verr := m.view(rec)
		if verr != nil {
			return nil, verr
		}
		out = append(out, view)
	}
	return out, nil
}

// Get returns one profile, redacted.
func (m *Manager) Get(ctx context.Context, id string) (ProfileView, error) {
	rec, err := m.store.GetProfile(ctx, id)
	if err != nil {
		return ProfileView{}, err
	}
	view, _, err := m.view(rec)
	return view, err
}

// WireGuardEdit is a structured (non-secret) edit of a WireGuard profile.
// The interface private key is never accepted from the API and is preserved.
type WireGuardEdit struct {
	Addresses  []string   `json:"addresses"`
	DNS        []string   `json:"dns"`
	ListenPort int        `json:"listen_port"`
	MTU        int        `json:"mtu"`
	Peers      []PeerEdit `json:"peers"`
}

// PeerEdit edits one peer. PresharedKey, when non-empty, replaces the stored
// key; ClearPresharedKey removes it; otherwise the existing key is preserved.
type PeerEdit struct {
	PublicKey           string   `json:"public_key"`
	PresharedKey        string   `json:"preshared_key"`
	ClearPresharedKey   bool     `json:"clear_preshared_key"`
	Endpoint            string   `json:"endpoint"`
	AllowedIPs          []string `json:"allowed_ips"`
	PersistentKeepalive int      `json:"persistent_keepalive"`
}

// EditInput is the request payload for updating a profile.
type EditInput struct {
	Name      string
	Provider  string
	Protocol  string
	Config    string
	Username  string
	Password  string
	WireGuard *WireGuardEdit
}

// Update renames/re-providers a profile and, optionally, replaces its full
// config text or applies a structured WireGuard edit. The tunnel must be down.
func (m *Manager) Update(ctx context.Context, id string, in EditInput) (ProfileView, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	rec, err := m.store.GetProfile(ctx, id)
	if err != nil {
		return ProfileView{}, err
	}
	if conn, found, cerr := m.store.ConnectionByProfile(ctx, id); cerr == nil && found && conn.State == "connected" {
		return ProfileView{}, fmt.Errorf("disconnect the tunnel before editing it")
	}

	_, existing, err := m.view(rec)
	if err != nil {
		return ProfileView{}, err
	}

	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = rec.Name
	}
	provider := strings.TrimSpace(in.Provider)
	if provider == "" {
		provider = rec.Provider
	}
	protocol := strings.ToLower(strings.TrimSpace(in.Protocol))
	if protocol == "" {
		protocol = rec.Protocol
	}
	driver, ok := m.drivers[protocol]
	if !ok {
		return ProfileView{}, fmt.Errorf("unsupported protocol %q", protocol)
	}

	var (
		profile Profile
		payload []byte
	)
	switch protocol {
	case "openvpn":
		ovpn := existing.OVPN
		if strings.TrimSpace(in.Config) != "" {
			parsed, perr := openvpn.Parse(in.Config)
			if perr != nil {
				return ProfileView{}, fmt.Errorf("invalid OpenVPN configuration: %w", perr)
			}
			if parsed.Username == "" && ovpn.Username != "" {
				parsed.Username = ovpn.Username
			}
			if parsed.Password == "" && ovpn.Password != "" {
				parsed.Password = ovpn.Password
			}
			ovpn = parsed
		}
		if strings.TrimSpace(in.Username) != "" {
			ovpn.Username = strings.TrimSpace(in.Username)
		}
		if in.Password != "" {
			ovpn.Password = in.Password
		}
		if ovpn.Username != "" && ovpn.Password != "" {
			ovpn.NeedsAuth = false
		}
		profile = Profile{ID: id, Name: name, Protocol: protocol, OVPN: ovpn}
		if verr := driver.Validate(profile); verr != nil {
			return ProfileView{}, fmt.Errorf("invalid profile: %w", verr)
		}
		payload, err = json.Marshal(ovpn)
	default:
		cfg := existing.WG
		switch {
		case strings.TrimSpace(in.Config) != "":
			parsed, perr := wireguard.Parse(in.Config)
			if perr != nil {
				return ProfileView{}, fmt.Errorf("invalid configuration: %w", perr)
			}
			cfg = parsed
		case in.WireGuard != nil:
			wg := in.WireGuard
			if len(wg.Addresses) > 0 {
				cfg.Addresses = append([]string(nil), wg.Addresses...)
			}
			if len(wg.DNS) > 0 {
				cfg.DNS = append([]string(nil), wg.DNS...)
			} else if wg.DNS != nil {
				cfg.DNS = nil
			}
			if wg.ListenPort > 0 {
				cfg.ListenPort = wg.ListenPort
			}
			if wg.MTU > 0 {
				cfg.MTU = wg.MTU
			}
			if len(wg.Peers) > 0 {
				peers := make([]wireguard.Peer, 0, len(wg.Peers))
				for i, pe := range wg.Peers {
					psk := ""
					if !pe.ClearPresharedKey {
						psk = pe.PresharedKey
						if psk == "" && i < len(cfg.Peers) {
							psk = cfg.Peers[i].PresharedKey
						}
					}
					peers = append(peers, wireguard.Peer{
						PublicKey:           pe.PublicKey,
						PresharedKey:        psk,
						Endpoint:            pe.Endpoint,
						AllowedIPs:          append([]string(nil), pe.AllowedIPs...),
						PersistentKeepalive: pe.PersistentKeepalive,
					})
				}
				cfg.Peers = peers
			}
		}
		profile = Profile{ID: id, Name: name, Protocol: protocol, WG: cfg}
		if verr := driver.Validate(profile); verr != nil {
			return ProfileView{}, fmt.Errorf("invalid profile: %w", verr)
		}
		payload, err = json.Marshal(cfg)
	}
	if err != nil {
		return ProfileView{}, fmt.Errorf("encode profile: %w", err)
	}
	sealed, err := m.box.Seal(payload)
	if err != nil {
		return ProfileView{}, fmt.Errorf("encrypt profile: %w", err)
	}

	rec.Name = name
	rec.Provider = provider
	rec.Protocol = protocol
	rec.ConfigEnc = sealed
	if err := m.store.UpdateProfile(ctx, rec); err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return ProfileView{}, fmt.Errorf("a profile named %q already exists", name)
		}
		return ProfileView{}, err
	}

	// Rewrite the interface config so policy routing keeps resolving it (down).
	if _, perr := driver.Prepare(ctx, profile); perr != nil {
		return ProfileView{}, fmt.Errorf("rewrite interface: %w", perr)
	}
	_ = m.store.AppendEvent(ctx, "profile.updated", fmt.Sprintf(`{"id":%q,"name":%q}`, id, name))

	saved, err := m.store.GetProfile(ctx, id)
	if err != nil {
		return ProfileView{}, err
	}
	view, _, err := m.view(saved)
	return view, err
}

// EnsurePrepared makes sure the profile's UCI interface exists (down), so
// policy routing can resolve it and fail closed even before the first connect.
func (m *Manager) EnsurePrepared(ctx context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	rec, err := m.store.GetProfile(ctx, id)
	if err != nil {
		return err
	}
	view, profile, err := m.view(rec)
	if err != nil {
		return err
	}
	driver := m.drivers[rec.Protocol]
	if driver == nil {
		return fmt.Errorf("no driver for protocol %q", rec.Protocol)
	}
	iface := view.Interface
	if iface == "" {
		return fmt.Errorf("profile %s: no interface name", id)
	}

	// Already defined? netifd knows it, nothing to do.
	if out, uerr := commandRunner(ctx, "uci", "show", "network."+iface); uerr == nil && strings.Contains(out, "=interface") {
		return nil
	}
	_, perr := driver.Prepare(ctx, profile)
	return perr
}

// SetEnabled enables or disables a profile.
func (m *Manager) SetEnabled(ctx context.Context, id string, enabled bool) (ProfileView, error) {
	if err := m.store.SetProfileEnabled(ctx, id, enabled); err != nil {
		return ProfileView{}, err
	}
	rec, err := m.store.GetProfile(ctx, id)
	if err != nil {
		return ProfileView{}, err
	}
	v, _, err := m.view(rec)
	return v, err
}

// Delete disconnects (best effort) and removes a profile.
func (m *Manager) Delete(ctx context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	rec, rerr := m.store.GetProfile(ctx, id)
	proto := "wireguard"
	fallbackName := id
	if rerr == nil {
		proto = rec.Protocol
		fallbackName = rec.Name
	}
	driver := m.drivers[proto]
	if driver == nil {
		driver = m.drivers["wireguard"]
	}
	if conn, found, err := m.store.ConnectionByProfile(ctx, id); err == nil && found {
		_ = driver.RemoveConfig(ctx, conn.Iface)
	} else {
		_ = driver.RemoveConfig(ctx, InterfaceName(fallbackName))
	}
	if err := m.store.DeleteProfile(ctx, id); err != nil {
		return err
	}
	_ = m.store.AppendEvent(ctx, "profile.deleted", fmt.Sprintf(`{"id":%q}`, id))
	m.persistRecovery(ctx)
	return nil
}

// Connect brings a profile up. The tunnel being up does not make it the
// default route — routing policies are a separate decision (M4).
func (m *Manager) Connect(ctx context.Context, id string) (ConnectionView, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	rec, err := m.store.GetProfile(ctx, id)
	if err != nil {
		return ConnectionView{}, err
	}
	view, profile, err := m.view(rec)
	if err != nil {
		return ConnectionView{}, err
	}
	driver := m.drivers[rec.Protocol]
	if driver == nil {
		return ConnectionView{}, fmt.Errorf("no driver for protocol %q", rec.Protocol)
	}

	conn := storage.ConnectionRecord{
		ID:        connectionID(id),
		ProfileID: id,
		Iface:     view.Interface,
		State:     "connecting",
	}
	_ = m.store.UpsertConnection(ctx, conn)

	iface, cerr := driver.Connect(ctx, profile)
	if iface != "" {
		conn.Iface = iface
	}
	if cerr != nil {
		conn.State = "error"
		conn.LastError = cerr.Error()
		_ = m.store.UpsertConnection(ctx, conn)
		_ = m.store.AppendEvent(ctx, "connection.state_changed", fmt.Sprintf(`{"profile_id":%q,"state":"error"}`, id))
		return ConnectionView{}, cerr
	}

	conn.State = "connected"
	conn.ConnectedAt = time.Now().UTC().Format(time.RFC3339)
	conn.LastError = ""
	if err := m.store.UpsertConnection(ctx, conn); err != nil {
		return ConnectionView{}, err
	}
	_ = m.store.AppendEvent(ctx, "connection.state_changed", fmt.Sprintf(`{"profile_id":%q,"state":"connected"}`, id))
	m.persistRecovery(ctx)
	m.log.Info("tunnel connected", "profile", rec.Name, "iface", conn.Iface)
	// Reload pbr so it can resolve the new interface gateway.
	if _, pbrErr := commandRunner(ctx, "service", "pbr", "reload"); pbrErr != nil {
		m.log.Warn("pbr reload after connect failed", "err", pbrErr)
	}

	return ConnectionView{
		ID:          conn.ID,
		ProfileID:   id,
		Interface:   conn.Iface,
		State:       conn.State,
		ConnectedAt: conn.ConnectedAt,
		Up:          true,
	}, nil
}

// Disconnect tears a profile's tunnel down.
func (m *Manager) Disconnect(ctx context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	conn, found, err := m.store.ConnectionByProfile(ctx, id)
	if err != nil {
		return err
	}
	if !found {
		return storage.ErrNotFound
	}
	driver := m.drivers["wireguard"]
	if derr := driver.Disconnect(ctx, conn.Iface); derr != nil {
		conn.State = "error"
		conn.LastError = derr.Error()
		_ = m.store.UpsertConnection(ctx, conn)
		return derr
	}
	conn.State = "down"
	conn.LastError = ""
	conn.ConnectedAt = ""
	if err := m.store.UpsertConnection(ctx, conn); err != nil {
		return err
	}
	_ = m.store.AppendEvent(ctx, "connection.state_changed", fmt.Sprintf(`{"profile_id":%q,"state":"down"}`, id))
	m.persistRecovery(ctx)
	// Reload pbr so it removes the routing rule for this interface.
	if _, pbrErr := commandRunner(ctx, "service", "pbr", "reload"); pbrErr != nil {
		m.log.Warn("pbr reload after disconnect failed", "err", pbrErr)
	}
	return nil
}

// Status returns persisted state plus live kernel facts.
func (m *Manager) Status(ctx context.Context, id string) (ConnectionView, error) {
	rec, err := m.store.GetProfile(ctx, id)
	if err != nil {
		return ConnectionView{}, err
	}
	_, _, err = m.view(rec)
	if err != nil {
		return ConnectionView{}, err
	}

	out := ConnectionView{ProfileID: id, Interface: InterfaceName(rec.Name), State: "down"}
	conn, found, err := m.store.ConnectionByProfile(ctx, id)
	if err != nil {
		return out, err
	}
	if found {
		out.ID = conn.ID
		out.State = conn.State
		out.LastError = conn.LastError
		out.ConnectedAt = conn.ConnectedAt
		out.UpdatedAt = conn.UpdatedAt
		if conn.Iface != "" {
			out.Interface = conn.Iface
		}
	}

	driver := m.drivers[rec.Protocol]
	if driver == nil {
		return out, nil
	}
	if st, serr := driver.Status(ctx, out.Interface); serr == nil {
		out.Up = st.Up
		out.Uptime = st.Uptime
	} else if out.LastError == "" {
		out.LastError = serr.Error()
	}
	if out.Up {
		if peers, perr := driver.Statistics(ctx, out.Interface); perr == nil {
			out.Peers = peers
		}
	}
	return out, nil
}

// ListConnections returns every persisted connection.
func (m *Manager) ListConnections(ctx context.Context) ([]ConnectionView, error) {
	records, err := m.store.ListConnections(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]ConnectionView, 0, len(records))
	for _, rec := range records {
		out = append(out, ConnectionView{
			ID:          rec.ID,
			ProfileID:   rec.ProfileID,
			Interface:   rec.Iface,
			State:       rec.State,
			LastError:   rec.LastError,
			ConnectedAt: rec.ConnectedAt,
			UpdatedAt:   rec.UpdatedAt,
		})
	}
	return out, nil
}

// view decrypts and redacts a stored profile.
func (m *Manager) view(rec storage.ProfileRecord) (ProfileView, Profile, error) {
	raw, err := m.box.Open(rec.ConfigEnc)
	if err != nil {
		return ProfileView{}, Profile{}, fmt.Errorf("decrypt profile %s: %w", rec.ID, err)
	}
	if rec.Protocol == "openvpn" {
		var ovpn openvpn.Config
		if err := json.Unmarshal(raw, &ovpn); err != nil {
			return ProfileView{}, Profile{}, fmt.Errorf("decode profile %s: %w", rec.ID, err)
		}
		view := ProfileView{
			ID:        rec.ID,
			Name:      rec.Name,
			Provider:  rec.Provider,
			Protocol:  rec.Protocol,
			Enabled:   rec.Enabled,
			Interface: InterfaceName(rec.Name),
			Addresses: []string{},
			Peers:     []PeerView{},
			Remotes:   ovpn.Remotes,
			NeedsAuth: ovpn.NeedsAuth,
			CreatedAt: rec.CreatedAt,
			UpdatedAt: rec.UpdatedAt,
		}
		return view, Profile{ID: rec.ID, Name: rec.Name, Protocol: rec.Protocol, OVPN: ovpn}, nil
	}

	var cfg wireguard.Config
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return ProfileView{}, Profile{}, fmt.Errorf("decode profile %s: %w", rec.ID, err)
	}

	safe := cfg.Redacted()
	view := ProfileView{
		ID:         rec.ID,
		Name:       rec.Name,
		Provider:   rec.Provider,
		Protocol:   rec.Protocol,
		Enabled:    rec.Enabled,
		Interface:  InterfaceName(rec.Name),
		Addresses:  safe.Addresses,
		DNS:        safe.DNS,
		ListenPort: safe.ListenPort,
		MTU:        safe.MTU,
		PublicKey:  cfg.PublicKey(),
		Peers:      make([]PeerView, 0, len(safe.Peers)),
		CreatedAt:  rec.CreatedAt,
		UpdatedAt:  rec.UpdatedAt,
	}
	for i, p := range safe.Peers {
		view.Peers = append(view.Peers, PeerView{
			PublicKey:           p.PublicKey,
			Endpoint:            p.Endpoint,
			AllowedIPs:          p.AllowedIPs,
			PersistentKeepalive: p.PersistentKeepalive,
			HasPresharedKey:     i < len(cfg.Peers) && cfg.Peers[i].PresharedKey != "",
		})
	}
	return view, Profile{ID: rec.ID, Name: rec.Name, Protocol: rec.Protocol, WG: cfg}, nil
}

func newID() (string, error) {
	buf := make([]byte, 6)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate id: %w", err)
	}
	return hex.EncodeToString(buf), nil
}

func connectionID(profileID string) string {
	return "conn_" + profileID
}

// ErrNotFound re-exported so API handlers can map it to 404.
var ErrNotFound = storage.ErrNotFound

// IsNotFound reports whether err is a not-found error.
func IsNotFound(err error) bool { return errors.Is(err, storage.ErrNotFound) }

// CleanupOrphans removes managed interfaces that no live connection claims.
// A crash mid-connect can otherwise leave a stale vpn_* section behind.
func (m *Manager) CleanupOrphans(ctx context.Context) ([]string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	profiles, err := m.store.ListProfiles(ctx)
	if err != nil {
		return nil, err
	}
	// Every configured profile keeps its interface; anything else is stale.
	keep := map[string]bool{}
	for _, p := range profiles {
		keep[InterfaceName(p.Name)] = true
	}

	driver := m.drivers["wireguard"]
	out, err := commandRunner(ctx, "uci", "show", "network")
	if err != nil {
		return nil, err
	}

	var removed []string
	for _, line := range strings.Split(out, "\n") {
		trimmed := strings.TrimSpace(line)
		if !strings.HasPrefix(trimmed, "network.vpn_") || !strings.HasSuffix(trimmed, "=interface") {
			continue
		}
		name := strings.TrimSuffix(strings.TrimPrefix(trimmed, "network."), "=interface")
		if keep[name] {
			continue
		}
		remover, ok := driver.(interface {
			RemoveConfig(context.Context, string) error
		})
		if !ok {
			continue
		}
		if derr := remover.RemoveConfig(ctx, name); derr != nil {
			m.log.Warn("orphan cleanup failed", "iface", name, "err", derr.Error())
			continue
		}
		removed = append(removed, name)
	}
	if len(removed) > 0 {
		m.log.Info("removed orphan tunnel interfaces", "interfaces", strings.Join(removed, ","))
	}
	return removed, nil
}
