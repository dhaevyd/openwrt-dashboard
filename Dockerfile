# ── VPN agent (built from source, never stale) ──────────────────────────────
# Cross-compiles the router daemon for musl/armv7 + arm64 inside the image build.
FROM --platform=$BUILDPLATFORM golang:1.24-alpine AS agent
ARG BUILDARCH
RUN apk add --no-cache curl xz tar
ARG ZIG_VERSION=0.13.0
RUN ZIG_ARCH=$([ "$BUILDARCH" = "arm64" ] && echo "aarch64" || echo "x86_64") \
 && curl -fsSL "https://ziglang.org/download/${ZIG_VERSION}/zig-linux-${ZIG_ARCH}-${ZIG_VERSION}.tar.xz" -o /tmp/zig.tar.xz \
 && tar -xJf /tmp/zig.tar.xz -C /opt \
 && ln -sf "/opt/zig-linux-${ZIG_ARCH}-${ZIG_VERSION}/zig" /usr/local/bin/zig
WORKDIR /src
COPY vpn-manager/go.mod vpn-manager/go.sum ./
RUN go mod download
COPY vpn-manager/ ./
# Version always comes from the app source, never from a build arg.
COPY package.json /tmp/app-package.json
RUN APP_VERSION="$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' /tmp/app-package.json | head -n1)" \
 && [ -n "$APP_VERSION" ] \
 && echo "building vpn-manager v$APP_VERSION (armv7 + arm64)" \
 && CGO_ENABLED=1 GOOS=linux GOARCH=arm GOARM=7 \
      CC="zig cc -target arm-linux-musleabihf -mcpu=cortex_a15" \
      go build -buildvcs=false -trimpath -ldflags "-s -w -X main.version=$APP_VERSION" \
        -o /out/vpn-manager-armv7 ./cmd/vpn-manager \
 && CGO_ENABLED=1 GOOS=linux GOARCH=arm64 \
      CC="zig cc -target aarch64-linux-musl" \
      go build -buildvcs=false -trimpath -ldflags "-s -w -X main.version=$APP_VERSION" \
        -o /out/vpn-manager-arm64 ./cmd/vpn-manager \
 && printf '%s\n' "$APP_VERSION" > /out/vpn-manager.version

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssh-client sshpass su-exec \
 && addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
# Agent bundle: the dashboard deploys/removes this over SSH itself.
COPY --from=agent /out/vpn-manager-armv7 ./vpn-manager/bin/vpn-manager-armv7
COPY --from=agent /out/vpn-manager-arm64 ./vpn-manager/bin/vpn-manager-arm64
COPY --from=agent /out/vpn-manager.version ./vpn-manager/bin/vpn-manager-armv7.version
COPY --from=agent /out/vpn-manager.version ./vpn-manager/bin/vpn-manager-arm64.version
COPY --chown=nextjs:nodejs vpn-manager/scripts ./vpn-manager/scripts
COPY --chown=nextjs:nodejs vpn-manager/packaging ./vpn-manager/packaging
RUN mkdir -p /app/data && chown nextjs:nodejs /app/data
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server.js"]
