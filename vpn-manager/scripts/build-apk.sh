#!/bin/sh
# Build an installable .apk for the router using the OpenWrt SDK.
#
# This is the packaging path; scripts/deploy.sh remains the fast dev path.
# Expect the first run to download ~200 MB of SDK and take 10+ minutes.
set -eu

TARGET="${TARGET:-ipq806x/generic}"
RELEASE="${RELEASE:-25.12.6}"
SDK_ROOT="${SDK_ROOT:-/home/dami/work/sdk}"
REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"

SDK_TARBALL="openwrt-sdk-${RELEASE}-$(echo "$TARGET" | tr '/' '-')_gcc-14.3.0_musl_eabi.Linux-x86_64.tar.zst"
SDK_URL="https://downloads.openwrt.org/releases/${RELEASE}/targets/${TARGET}/${SDK_TARBALL}"

mkdir -p "$SDK_ROOT"
cd "$SDK_ROOT"

if [ ! -d "sdk" ]; then
  echo "== downloading SDK =="
  curl -L -o "$SDK_TARBALL" "$SDK_URL"
  zstd -d -f "$SDK_TARBALL" -o sdk.tar
  mkdir -p sdk
  tar -xf sdk.tar -C sdk --strip-components=1
  rm -f sdk.tar
fi

cd sdk
echo "== installing package sources =="
rm -rf package/vpn-manager
mkdir -p package/vpn-manager
cp "$REPO_DIR/packaging/openwrt/Makefile" package/vpn-manager/Makefile
cp -r "$REPO_DIR/packaging/openwrt/files" package/vpn-manager/files
rm -rf package/vpn-manager/files/vpn-manager.init.bak

# Go is provided through the packages feed.
./scripts/feeds update -a >/dev/null
./scripts/feeds install golang >/dev/null

echo "== building package =="
make defconfig >/dev/null
make package/vpn-manager/compile V=s

echo "== done =="
find bin -name 'vpn-manager*.apk' -print
