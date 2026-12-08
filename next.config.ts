import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  async rewrites() {
    const routerUrl = process.env.ROUTER_URL || "http://192.168.2.1";
    const adguardUrl = process.env.ADGUARD_URL || "http://192.168.2.1:8080";
    return [
      {
        source: "/router-ubus/:path*",
        destination: `${routerUrl}/ubus/:path*`,
      },
      {
        source: "/router-adguard/:path*",
        destination: `${adguardUrl}/:path*`,
      },
    ];
  },
};

export default nextConfig;
