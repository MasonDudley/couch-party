import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.COUCH_PARTY_BUILD_DIR ?? ".next",
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*", "*.local", "*.trycloudflare.com"],
};

export default nextConfig;
