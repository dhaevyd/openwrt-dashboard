package tunnels

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"
)

const testOVPN = "client\nremote 192.0.2.10 1194\nauth-user-pass\n<ca>\nMIIB\n</ca>\n"

func TestOpenVPNLifecycle(t *testing.T) {
	mgr, _ := newTestManager(t)
	ctx := context.Background()

	var calls []string
	orig := commandRunner
	t.Cleanup(func() { commandRunner = orig })
	commandRunner = func(_ context.Context, name string, args ...string) (string, error) {
		calls = append(calls, name+" "+strings.Join(args, " "))
		switch {
		case name == "ip":
			return "inet 10.8.0.2/24", nil
		case name == "uci" && args[0] == "add":
			return "cfg01", nil
		}
		return "", nil
	}
	drv := &OVPNDriver{ConfigDir: t.TempDir(), SysDir: t.TempDir(), ConnectTimeout: time.Second}
	mgr.drivers["openvpn"] = drv

	if _, err := mgr.Create(ctx, NewProfileInput{Name: "ov", Config: testOVPN}); err == nil {
		t.Fatal("expected missing credentials error")
	}
	p, err := mgr.Create(ctx, NewProfileInput{Name: "ov", Config: testOVPN, Username: "bob", Password: "hunter2"})
	if err != nil {
		t.Fatalf("Create: %v", err)
	}
	if p.Protocol != "openvpn" || p.Provider != "openvpn" || !p.NeedsAuth || p.Remotes[0] != "192.0.2.10:1194" {
		t.Fatalf("bad view: %+v", p)
	}
	if _, err := mgr.Connect(ctx, p.ID); err != nil {
		t.Fatalf("Connect: %v", err)
	}
	info, err := os.Stat(drv.authPath("vpn_ov"))
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("auth file: %v", err)
	}
	if err := mgr.Disconnect(ctx, p.ID); err != nil {
		t.Fatalf("Disconnect: %v", err)
	}
	if err := mgr.Delete(ctx, p.ID); err != nil {
		t.Fatalf("Delete: %v", err)
	}
	if _, err := os.Stat(drv.confPath("vpn_ov")); !os.IsNotExist(err) {
		t.Error("profile file left behind")
	}
	all := strings.Join(calls, "\n")
	if strings.Contains(all, "hunter2") {
		t.Error("password reached a command line")
	}
	for _, want := range []string{"/etc/init.d/openvpn start vpn_ov", "/etc/init.d/openvpn stop vpn_ov", "network.vpn_ov.device=tun_ov"} {
		if !strings.Contains(all, want) {
			t.Errorf("missing call %q", want)
		}
	}
}
