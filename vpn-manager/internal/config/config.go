// Package config loads and validates the on-router configuration file.
package config

import (
	"encoding/json"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
)

// Config is the on-disk config at /etc/vpn-manager/config.json.
type Config struct {
	API       API       `json:"api"`
	Storage   Storage   `json:"storage"`
	Logging   Logging   `json:"logging"`
	WireGuard WireGuard `json:"wireguard"`
}

// API holds the dashboard-facing HTTP API settings.
type API struct {
	Listen string `json:"listen"`
	// Token is the bearer token the dashboard must present.
	Token string `json:"token"`
}

// Storage describes where persistent and internal state lives.
type Storage struct {
	// DataDir is on the USB drive; it must already be mounted.
	DataDir string `json:"data_dir"`
	// InternalDir is on internal flash (config + recovery state).
	InternalDir string `json:"internal_dir"`
	// RequireMount refuses to start if DataDir is not a real mountpoint,
	// so a missing USB drive never yields a silently empty database.
	RequireMount        bool `json:"require_mount"`
	MountTimeoutSeconds int  `json:"mount_timeout_seconds"`
}

// Logging controls log verbosity.
type Logging struct {
	Level string `json:"level"`
}

// WireGuard holds paths used by the WireGuard driver (M3).
type WireGuard struct {
	ConfigDir string `json:"config_dir"`
}

func defaults() *Config {
	return &Config{
		API: API{Listen: "0.0.0.0:8787"},
		Storage: Storage{
			DataDir:             "/mnt/wrt-storage/vpn-data",
			InternalDir:         "/etc/vpn-manager",
			RequireMount:        true,
			MountTimeoutSeconds: 180,
		},
		Logging:   Logging{Level: "info"},
		WireGuard: WireGuard{ConfigDir: "/etc/wireguard"},
	}
}

// Load reads path, applies defaults for missing fields and validates the result.
func Load(path string) (*Config, error) {
	cfg := defaults()

	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config %s: %w", path, err)
	}
	if err := json.Unmarshal(raw, cfg); err != nil {
		return nil, fmt.Errorf("parse config %s: %w", path, err)
	}
	if err := cfg.validate(); err != nil {
		return nil, err
	}
	return cfg, nil
}

func (c *Config) validate() error {
	if c.API.Listen == "" {
		return fmt.Errorf("api.listen is empty")
	}
	if _, _, err := net.SplitHostPort(c.API.Listen); err != nil {
		return fmt.Errorf("api.listen %q: %w", c.API.Listen, err)
	}
	if len(c.API.Token) < 16 {
		return fmt.Errorf("api.token must be at least 16 characters")
	}
	if strings.HasPrefix(c.API.Token, "change-me") {
		return fmt.Errorf("api.token is still the placeholder value")
	}
	for name, dir := range map[string]string{
		"storage.data_dir":     c.Storage.DataDir,
		"storage.internal_dir": c.Storage.InternalDir,
	} {
		if !filepath.IsAbs(dir) {
			return fmt.Errorf("%s must be an absolute path, got %q", name, dir)
		}
	}
	if c.Storage.RequireMount && filepath.Clean(c.Storage.DataDir) == "/" {
		return fmt.Errorf("storage.data_dir must not be / when require_mount is true")
	}
	if c.Storage.MountTimeoutSeconds <= 0 {
		c.Storage.MountTimeoutSeconds = 180
	}
	switch c.Logging.Level {
	case "debug", "info", "warn", "error":
	default:
		return fmt.Errorf("logging.level must be debug|info|warn|error, got %q", c.Logging.Level)
	}
	return nil
}

// DBPath is the SQLite database location inside DataDir.
func (c *Config) DBPath() string {
	return filepath.Join(c.Storage.DataDir, "database", "vpn.db")
}

// LogPath is the on-disk log file inside DataDir.
func (c *Config) LogPath() string {
	return filepath.Join(c.Storage.DataDir, "logs", "vpn-manager.log")
}
