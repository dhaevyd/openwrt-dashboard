package tunnels

import "testing"

func TestParseWGDump(t *testing.T) {
	dump := "privkey\tpubkey\t51820\toff\n" +
		"peerkey1\t(none)\t1.2.3.4:51820\t10.0.0.0/24,fd00::/64\t1700000000\t1024\t2048\t25\n" +
		"peerkey2\t(none)\t(none)\t(none)\t0\t0\t0\toff\n"

	stats := parseWGDump(dump)
	if len(stats) != 2 {
		t.Fatalf("stats = %d, want 2", len(stats))
	}
	if stats[0].PublicKey != "peerkey1" || stats[0].ReceiveBytes != 1024 || stats[0].TransmitBytes != 2048 {
		t.Fatalf("first peer parsed wrong: %+v", stats[0])
	}
	if stats[0].LatestHandshake != 1700000000 {
		t.Fatalf("handshake = %d", stats[0].LatestHandshake)
	}
	if len(stats[0].AllowedIPs) != 2 {
		t.Fatalf("allowed ips = %v", stats[0].AllowedIPs)
	}
	if stats[1].Endpoint != "" || stats[1].AllowedIPs != nil {
		t.Fatalf("empty peer should have no endpoint/allowed ips: %+v", stats[1])
	}

	if got := parseWGDump(""); len(got) != 0 {
		t.Fatalf("empty dump should yield no peers, got %v", got)
	}
}

func TestInterfaceName(t *testing.T) {
	if got := InterfaceName("a1b2c3d4e5f6"); got != "vpn_a1b2c3d4e5" {
		t.Errorf("interface names must stay <= 15 chars")
		t.Errorf("InterfaceName = %q", got)
	}
	if got := InterfaceName("ABCD_EF"); got != "vpn_abcdef" {
		t.Errorf("InterfaceName should sanitise: %q", got)
	}
	if got := InterfaceName("!!!"); got != "" {
		t.Errorf("InterfaceName should reject non-alphanumeric ids: %q", got)
	}
}
