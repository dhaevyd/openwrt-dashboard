package deps

import (
	"context"
	"strings"
	"testing"
)

func fake(present map[string]bool, calls *[]string) Installer {
	return Installer{
		Exists: func(p string) bool { return present[p] },
		Run: func(_ context.Context, name string, args ...string) (string, error) {
			call := name + " " + strings.Join(args, " ")
			*calls = append(*calls, call)
			if strings.HasPrefix(call, "apk add") {
				for _, d := range required {
					present[d.path] = true
				}
			}
			return "", nil
		},
	}
}

func TestEnsureInstallsOnlyMissing(t *testing.T) {
	var calls []string
	present := map[string]bool{"/usr/bin/apk": true, "/usr/bin/wg": true}
	added, err := fake(present, &calls).Ensure(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(added, " "); got != "openvpn-openssl pbr" {
		t.Fatalf("added %q", got)
	}
	want := "apk update|apk add openvpn-openssl pbr|/etc/init.d/openvpn enable|/etc/init.d/pbr enable"
	if got := strings.Join(calls, "|"); got != want {
		t.Fatalf("calls %q", got)
	}

	calls = nil
	if added, err := fake(present, &calls).Ensure(context.Background()); err != nil || added != nil || calls != nil {
		t.Fatalf("second run should be a no-op: %v %v %v", added, err, calls)
	}
}
