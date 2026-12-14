// Package deps installs the router packages the agent needs.
package deps

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"strings"
)

// dependency is present when its file exists, so an equivalent package already
// installed (openvpn-mbedtls, say) is left alone.
type dependency struct {
	pkg     string
	path    string
	service string // init script to enable after install
}

var required = []dependency{
	{pkg: "wireguard-tools", path: "/usr/bin/wg"},
	{pkg: "openvpn-openssl", path: "/usr/sbin/openvpn", service: "/etc/init.d/openvpn"},
	{pkg: "pbr", path: "/etc/init.d/pbr", service: "/etc/init.d/pbr"},
}

// Installer is the system access Ensure needs; tests replace it.
type Installer struct {
	Exists func(path string) bool
	Run    func(ctx context.Context, name string, args ...string) (string, error)
}

// System talks to the real router.
func System() Installer {
	return Installer{
		Exists: func(path string) bool { _, err := os.Stat(path); return err == nil },
		Run: func(ctx context.Context, name string, args ...string) (string, error) {
			out, err := exec.CommandContext(ctx, name, args...).CombinedOutput()
			return strings.TrimSpace(string(out)), err
		},
	}
}

// Ensure installs whatever is missing and returns the packages it added.
// It does nothing, and needs no network, when everything is present.
func (i Installer) Ensure(ctx context.Context) ([]string, error) {
	var missing []dependency
	for _, d := range required {
		if !i.Exists(d.path) {
			missing = append(missing, d)
		}
	}
	if len(missing) == 0 {
		return nil, nil
	}

	// OpenWrt 25.x ships apk; 24.10 and earlier ship opkg.
	manager, install := "apk", "add"
	if !i.Exists("/usr/bin/apk") {
		manager, install = "opkg", "install"
	}
	args := []string{install}
	var names []string
	for _, d := range missing {
		args = append(args, d.pkg)
		names = append(names, d.pkg)
	}
	if out, err := i.Run(ctx, manager, "update"); err != nil {
		return nil, fmt.Errorf("%s update: %w: %s", manager, err, out)
	}
	if out, err := i.Run(ctx, manager, args...); err != nil {
		return nil, fmt.Errorf("%s %s: %w: %s", manager, strings.Join(args, " "), err, out)
	}
	for _, d := range missing {
		if !i.Exists(d.path) {
			return nil, fmt.Errorf("%s installed but %s is still missing", d.pkg, d.path)
		}
		if d.service != "" {
			if out, err := i.Run(ctx, d.service, "enable"); err != nil {
				return names, fmt.Errorf("enable %s: %w: %s", d.service, err, out)
			}
		}
	}
	return names, nil
}
