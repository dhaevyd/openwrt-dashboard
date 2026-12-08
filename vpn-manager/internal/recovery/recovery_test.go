package recovery

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWriteReadRoundTrip(t *testing.T) {
	dir := t.TempDir()

	if _, ok, err := Read(dir); err != nil || ok {
		t.Fatalf("Read on empty dir: ok=%v err=%v", ok, err)
	}

	in := State{
		Connections: []Conn{{ProfileID: "p1", Interface: "vpn_p1"}},
		Policies: []Policy{
			{Scope: "default", Target: "", RouteMode: "profile", ProfileID: "p1", Fallback: "block", Enabled: true},
			{Scope: "device", Target: "aa:bb:cc:dd:ee:ff", RouteMode: "wan", Fallback: "allow", Enabled: true},
		},
	}
	if err := Write(dir, in); err != nil {
		t.Fatalf("Write: %v", err)
	}

	info, err := os.Stat(Path(dir))
	if err != nil {
		t.Fatalf("stat recovery file: %v", err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("recovery file mode = %v, want 0600", info.Mode().Perm())
	}

	out, ok, err := Read(dir)
	if err != nil || !ok {
		t.Fatalf("Read: ok=%v err=%v", ok, err)
	}
	if out.Version != 1 || out.UpdatedAt == "" {
		t.Errorf("bad envelope: %+v", out)
	}
	if len(out.Connections) != 1 || len(out.Policies) != 2 {
		t.Errorf("round trip mismatch: %+v", out)
	}
}

func TestWriteIsAtomicOnCorruptFile(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, fileName), []byte("{not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, _, err := Read(dir); err == nil {
		t.Fatal("expected parse error for corrupt recovery file")
	}
	if err := Write(dir, State{}); err != nil {
		t.Fatalf("Write over corrupt file: %v", err)
	}
	if _, ok, err := Read(dir); err != nil || !ok {
		t.Fatalf("Read after rewrite: ok=%v err=%v", ok, err)
	}
}
