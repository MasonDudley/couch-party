import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.COUCH_PARTY_BUILD_DIR ?? ".next",
  // Lets phones on the same Wi-Fi load the dev server by the Mac's LAN address.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*", "*.local", "*.trycloudflare.com"],
};

export default nextConfig;
