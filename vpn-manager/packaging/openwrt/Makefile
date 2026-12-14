# OpenWrt package definition for vpn-manager.
#
# Build with the OpenWrt SDK (see scripts/build-apk.sh):
#   make package/vpn-manager/compile V=s
include $(TOPDIR)/rules.mk

PKG_NAME:=vpn-manager
PKG_VERSION:=0.1.0
PKG_RELEASE:=1
PKG_LICENSE:=MIT
PKG_MAINTAINER:=d4rknetwork

PKG_BUILD_DIR:=$(BUILD_DIR)/$(PKG_NAME)-$(PKG_VERSION)
PKG_BUILD_DEPENDS:=golang/host
PKG_BUILD_PARALLEL:=1
PKG_BUILD_FLAGS:=no-mips16

GO_PKG:=github.com/dhaevyd/vpn-manager
GO_PKG_BUILD_PKG:=./cmd/vpn-manager
GO_PKG_LDFLAGS_X:=main.version=$(PKG_VERSION)

include $(INCLUDE_DIR)/package.mk
include $(TOPDIR)/feeds/packages/lang/golang/golang-package.mk

define Package/vpn-manager
  SECTION:=net
  CATEGORY:=Network
  SUBMENU:=VPN
  TITLE:=d4rknetwork VPN Manager (WireGuard tunnels + pbr policy routing)
  URL:=https://github.com/dhaevyd/vpn-manager
  DEPENDS:=$(GO_ARCH_DEPENDS) +kmod-wireguard +wireguard-tools +openvpn-openssl +pbr
endef

define Package/vpn-manager/description
  procd-supervised VPN manager daemon for the d4rknetwork dashboard.
  Owns WireGuard tunnels through UCI/netifd and applies policy routing
  through pbr, with fail-closed routing on tunnel failure.
endef

define Package/vpn-manager/conffiles
/etc/vpn-manager/config.json
endef

define Package/vpn-manager/install
	$(INSTALL_DIR) $(1)/usr/sbin
	$(INSTALL_BIN) $(GO_PKG_BUILD_BIN_DIR)/vpn-manager $(1)/usr/sbin/vpn-manager
	$(INSTALL_DIR) $(1)/etc/init.d
	$(INSTALL_BIN) ./files/vpn-manager.init $(1)/etc/init.d/vpn-manager
	$(INSTALL_DIR) $(1)/etc/vpn-manager
	$(INSTALL_CONF) ./files/config.json $(1)/etc/vpn-manager/config.json
	$(INSTALL_DIR) $(1)/usr/share/vpn-manager
	$(INSTALL_BIN) ./files/postinst.sh $(1)/usr/share/vpn-manager/postinst.sh
endef

define Package/vpn-manager/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	# Generate an API token on first install instead of shipping a placeholder.
	if grep -q 'CHANGE-ME' /etc/vpn-manager/config.json 2>/dev/null; then
		token=$$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32)
		sed -i "s/CHANGE-ME[^\"]*/$$token/" /etc/vpn-manager/config.json
		chmod 600 /etc/vpn-manager/config.json
		logger -t vpn-manager "generated API token in /etc/vpn-manager/config.json"
	fi
	/etc/init.d/vpn-manager enable
}
endef

$(eval $(call BuildPackage,vpn-manager))
