package config

import (
	"os"
	"path/filepath"
	"testing"
)

func writeCfg(t *testing.T, body string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "config.json")
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatalf("write config: %v", err)
	}
	return path
}

func TestLoadValid(t *testing.T) {
	path := writeCfg(t, `{
		"api": {"listen": "0.0.0.0:8787", "token": "0123456789abcdef"},
		"storage": {"data_dir": "/mnt/wrt-storage/vpn-data", "internal_dir": "/etc/vpn-manager"}
	}`)

	cfg, err := Load(path)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if !cfg.Storage.RequireMount {
		t.Error("require_mount should default to true")
	}
	if cfg.Storage.MountTimeoutSeconds != 180 {
		t.Errorf("mount timeout = %d, want 180", cfg.Storage.MountTimeoutSeconds)
	}
	if cfg.Logging.Level != "info" {
		t.Errorf("log level = %q, want info", cfg.Logging.Level)
	}
	if cfg.DBPath() != "/mnt/wrt-storage/vpn-data/database/vpn.db" {
		t.Errorf("DBPath = %q", cfg.DBPath())
	}
}

func TestLoadRejects(t *testing.T) {
	cases := map[string]string{
		"short token":                    `{"api":{"listen":"0.0.0.0:8787","token":"short"}}`,
		"placeholder token":              `{"api":{"listen":"0.0.0.0:8787","token":"change-me-please-change-me"}}`,
		"bad listen":                     `{"api":{"listen":"nonsense","token":"0123456789abcdef"}}`,
		"relative data dir":              `{"api":{"listen":"0.0.0.0:8787","token":"0123456789abcdef"},"storage":{"data_dir":"relative/path"}}`,
		"root data dir with mount check": `{"api":{"listen":"0.0.0.0:8787","token":"0123456789abcdef"},"storage":{"data_dir":"/","require_mount":true}}`,
		"bad log level":                  `{"api":{"listen":"0.0.0.0:8787","token":"0123456789abcdef"},"logging":{"level":"verbose"}}`,
	}
	for name, body := range cases {
		if _, err := Load(writeCfg(t, body)); err == nil {
			t.Errorf("%s: expected validation error, got nil", name)
		}
	}
}
