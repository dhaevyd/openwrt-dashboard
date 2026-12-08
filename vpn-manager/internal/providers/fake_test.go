package providers

type fakeLoginProvider struct{}

func (fakeLoginProvider) Name() string        { return "fakelogin" }
func (fakeLoginProvider) Description() string { return "test adapter" }
func (fakeLoginProvider) Protocol() string    { return "wireguard" }
func (fakeLoginProvider) TunnelReady() bool   { return true }
func (fakeLoginProvider) Capabilities() Capabilities {
	return Capabilities{Login: true, ConfigGeneration: true}
}
