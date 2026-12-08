// Package recovery keeps the last known-good state on internal flash so the
// daemon can restore a safe configuration on boot even when the USB drive or
// database is unavailable.
package recovery

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// State is the snapshot written after every successful configuration change.
type State struct {
	Version     int      `json:"version"`
	UpdatedAt   string   `json:"updated_at"`
	Connections []Conn   `json:"connections"`
	Policies    []Policy `json:"policies"`
}

// Conn records which tunnels were supposed to be up.
type Conn struct {
	ProfileID string `json:"profile_id"`
	Interface string `json:"iface"`
}

// Policy mirrors a routing policy without secrets.
type Policy struct {
	Scope     string `json:"scope"`
	Target    string `json:"target"`
	RouteMode string `json:"route_mode"`
	ProfileID string `json:"profile_id,omitempty"`
	Fallback  string `json:"fallback"`
	Enabled   bool   `json:"enabled"`
}

const fileName = "recovery.json"

// Path returns the recovery file location inside the internal config dir.
func Path(internalDir string) string {
	return filepath.Join(internalDir, fileName)
}

// Write atomically replaces the recovery snapshot (tmp + fsync + rename).
func Write(internalDir string, st State) error {
	st.Version = 1
	st.UpdatedAt = time.Now().UTC().Format(time.RFC3339)

	payload, err := json.MarshalIndent(st, "", "  ")
	if err != nil {
		return fmt.Errorf("encode recovery state: %w", err)
	}

	if err := os.MkdirAll(internalDir, 0o750); err != nil {
		return fmt.Errorf("create internal dir: %w", err)
	}
	tmp, err := os.CreateTemp(internalDir, ".recovery-*.tmp")
	if err != nil {
		return fmt.Errorf("create temp recovery file: %w", err)
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)

	if err := tmp.Chmod(0o600); err != nil {
		tmp.Close()
		return fmt.Errorf("chmod temp recovery file: %w", err)
	}
	if _, err := tmp.Write(payload); err != nil {
		tmp.Close()
		return fmt.Errorf("write temp recovery file: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return fmt.Errorf("fsync temp recovery file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp recovery file: %w", err)
	}
	if err := os.Rename(tmpName, Path(internalDir)); err != nil {
		return fmt.Errorf("rename recovery file: %w", err)
	}
	return nil
}

// Read loads the snapshot; a missing file is not an error (first boot).
func Read(internalDir string) (State, bool, error) {
	var st State
	raw, err := os.ReadFile(Path(internalDir))
	if err != nil {
		if os.IsNotExist(err) {
			return st, false, nil
		}
		return st, false, fmt.Errorf("read recovery state: %w", err)
	}
	if err := json.Unmarshal(raw, &st); err != nil {
		return st, false, fmt.Errorf("parse recovery state: %w", err)
	}
	return st, true, nil
}
