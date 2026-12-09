package routing

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/dhaevyd/vpn-manager/internal/recovery"
	"github.com/dhaevyd/vpn-manager/internal/storage"
	"github.com/dhaevyd/vpn-manager/internal/tunnels"
)

// Status is the applied routing state.
type Status struct {
	Enabled           bool             `json:"enabled"`
	StrictEnforcement bool             `json:"strict_enforcement"`
	Policies          []RenderedPolicy `json:"policies"`
	Verified          bool             `json:"verified"`
	LastError         string           `json:"last_error,omitempty"`
	AppliedAt         string           `json:"applied_at,omitempty"`
}

// Manager owns policy routing. All interface/route changes are serialised.
type Manager struct {
	store       *storage.Store
	log         *slog.Logger
	uplink      string
	configPath  string
	dataDir     string
	internalDir string
	mu          sync.Mutex
	last        Status
	runner      func(ctx context.Context, name string, args ...string) (string, error)
	// EnsureInterface is wired to tunnels.Manager.EnsurePrepared so a policy can
	// resolve its interface even if the tunnel was never connected.
	EnsureInterface func(ctx context.Context, profileID string) error
}

// NewManager builds a routing manager.
func NewManager(store *storage.Store, log *slog.Logger, uplink, dataDir, internalDir string) *Manager {
	return &Manager{
		store:       store,
		log:         log,
		uplink:      uplink,
		configPath:  "/etc/config/pbr",
		dataDir:     dataDir,
		internalDir: internalDir,
		runner:      run,
	}
}

// Current returns the last applied status.
func (m *Manager) Current() Status {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.last
}

// Reconcile renders the pbr config from the database, applies it, verifies the
// result and rolls back if verification fails.
func (m *Manager) Reconcile(ctx context.Context) (Status, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.reconcileLocked(ctx)
}

func (m *Manager) reconcileLocked(ctx context.Context) (Status, error) {
	policies, err := m.store.ListPolicies(ctx)
	if err != nil {
		return m.last, err
	}

	// Make sure every profile referenced by an enabled policy has its interface
	// configured, otherwise pbr rejects the policy with "no assigned interface".
	if m.EnsureInterface != nil {
		for _, p := range policies {
			if !p.Enabled || p.RouteMode != "profile" || p.ProfileID == "" {
				continue
			}
			if ierr := m.EnsureInterface(ctx, p.ProfileID); ierr != nil {
				m.log.Warn("ensure interface", "profile", p.ProfileID, "err", ierr.Error())
			}
		}
	}

	cfgText, rendered, strict, err := Render(RenderInput{
		Policies: policies,
		InterfaceFor: func(profileID string) string {
			rec, gerr := m.store.GetProfile(ctx, profileID)
			if gerr != nil {
				return ""
			}
			return tunnels.InterfaceName(rec.Name)
		},
		Uplink: m.uplink,
	})
	if err != nil {
		return m.last, err
	}
	if len(rendered) == 0 {
		cfgText = disabledConfig
	}

	previous, hadPrevious, err := m.snapshot()
	if err != nil {
		return m.last, err
	}

	if err := m.writeConfig(cfgText); err != nil {
		return m.last, err
	}

	applyErr := m.reload(ctx)
	status := Status{
		Enabled:           len(rendered) > 0,
		StrictEnforcement: strict,
		Policies:          rendered,
		AppliedAt:         time.Now().UTC().Format(time.RFC3339),
	}

	if applyErr == nil {
		applyErr = m.verify(ctx, len(rendered) > 0)
	}

	if applyErr != nil {
		status.Verified = false
		status.LastError = applyErr.Error()
		m.log.Error("routing apply failed, rolling back", "err", applyErr.Error())

		if hadPrevious {
			if rerr := m.writeConfig(previous); rerr == nil {
				_ = m.reload(ctx)
			} else {
				m.log.Error("routing rollback write failed", "err", rerr.Error())
			}
		} else if rerr := m.writeConfig(disabledConfig); rerr == nil {
			_ = m.reload(ctx)
		}

		m.last = status
		return status, fmt.Errorf("routing apply rolled back: %w", applyErr)
	}

	status.Verified = true
	m.last = status
	m.persistRecovery(ctx, rendered)
	m.log.Info("routing applied", "policies", len(rendered), "strict", strict)
	return status, nil
}

// snapshot reads the current pbr config for rollback.
func (m *Manager) snapshot() (string, bool, error) {
	raw, err := os.ReadFile(m.configPath)
	if err != nil {
		if os.IsNotExist(err) {
			return "", false, nil
		}
		return "", false, fmt.Errorf("read %s: %w", m.configPath, err)
	}
	backupDir := filepath.Join(m.dataDir, "backups")
	if err := os.MkdirAll(backupDir, 0o750); err != nil {
		return "", false, fmt.Errorf("create backup dir: %w", err)
	}
	name := filepath.Join(backupDir, fmt.Sprintf("pbr-%s.conf", time.Now().UTC().Format("20060102T150405Z")))
	if err := os.WriteFile(name, raw, 0o600); err != nil {
		return "", false, fmt.Errorf("write pbr backup: %w", err)
	}
	return string(raw), true, nil
}

// writeConfig replaces /etc/config/pbr atomically.
func (m *Manager) writeConfig(content string) error {
	dir := filepath.Dir(m.configPath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create %s: %w", dir, err)
	}
	tmp, err := os.CreateTemp(dir, ".pbr-*.tmp")
	if err != nil {
		return fmt.Errorf("create temp pbr config: %w", err)
	}
	name := tmp.Name()
	defer os.Remove(name)

	if err := tmp.Chmod(0o600); err != nil {
		tmp.Close()
		return err
	}
	if _, err := tmp.WriteString(content); err != nil {
		tmp.Close()
		return fmt.Errorf("write pbr config: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(name, m.configPath)
}

func (m *Manager) reload(ctx context.Context) error {
	// `reload` exits 2 on pbr 1.2.2 (it reports "not running" even when it is),
	// so restart is the supported path here.
	out, err := m.runner(ctx, "/etc/init.d/pbr", "restart")
	if err != nil {
		return fmt.Errorf("pbr restart: %w (%s)", err, truncate(out, 200))
	}
	return nil
}

// verify checks that fw4 actually carries (or no longer carries) pbr policy
// rules. pbr 1.2.x hooks into `inet fw4`; it does not create its own table.
func (m *Manager) verify(ctx context.Context, expectPolicies bool) error {
	out, err := m.runner(ctx, "nft", "list", "chain", "inet", "fw4", "pbr_prerouting")
	if err != nil {
		out = ""
	}
	// With policies, pbr_prerouting jumps into a mark chain; without them it
	// only contains the early return.
	hasPolicyRule := strings.Contains(out, "pbr_mark_")

	if expectPolicies {
		if !hasPolicyRule {
			return fmt.Errorf("pbr installed no policy rules: a policy target interface is probably missing from UCI (check `uci show network | grep vpn_`)")
		}
		return nil
	}
	if hasPolicyRule {
		return fmt.Errorf("pbr policy rules still installed with no policies configured")
	}
	return nil
}

// persistRecovery records the applied routing state on internal flash.
func (m *Manager) persistRecovery(ctx context.Context, rendered []RenderedPolicy) {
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
	sort.Slice(rendered, func(i, j int) bool { return rendered[i].ID < rendered[j].ID })
	for _, rp := range rendered {
		st.Policies = append(st.Policies, recovery.Policy{
			Scope:     rp.Scope,
			Target:    rp.Target,
			RouteMode: "profile",
			ProfileID: "",
			Fallback:  rp.Fallback,
			Enabled:   true,
		})
	}
	if err := recovery.Write(m.internalDir, st); err != nil {
		m.log.Warn("write recovery state", "err", err.Error())
	}
}

func run(ctx context.Context, name string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	out, err := cmd.CombinedOutput()
	return strings.TrimSpace(string(out)), err
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
