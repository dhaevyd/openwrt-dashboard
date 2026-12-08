# vpn-manager — build helpers
#
#   make build          # host build (dev)
#   make build-router   # armv7 cross build for OpenWrt (CGO + musl toolchain)
#   make test
#   make vet

BINARY      := vpn-manager
VERSION     := $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
LDFLAGS     := -s -w -X main.version=$(VERSION)
GOFLAGS_EXTRA := -buildvcs=false
TOOLCHAIN   ?= /home/dami/work/toolchains/openwrt-toolchain-25.12.6-ipq806x-generic_gcc-14.3.0_musl_eabi.Linux-x86_64/toolchain-arm_cortex-a15+neon-vfpv4_gcc-14.3.0_musl_eabi
CC_ROUTER   ?= $(TOOLCHAIN)/bin/arm-openwrt-linux-muslgnueabi-gcc

.PHONY: build build-router test vet clean

build:
	CGO_ENABLED=1 go build $(GOFLAGS_EXTRA) -trimpath -ldflags "$(LDFLAGS)" -o bin/$(BINARY) ./cmd/vpn-manager

build-router:
	@test -x "$(CC_ROUTER)" || { echo "toolchain gcc not found at $(CC_ROUTER)"; exit 1; }
	CGO_ENABLED=1 \
	GOOS=linux GOARCH=arm GOARM=7 \
	CC="$(CC_ROUTER)" \
	CGO_CFLAGS="-O2" \
	go build $(GOFLAGS_EXTRA) -trimpath -ldflags "$(LDFLAGS)" -o bin/$(BINARY)-armv7 ./cmd/vpn-manager

test:
	go test ./...

vet:
	go vet ./...

clean:
	rm -rf bin
