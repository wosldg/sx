import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
    "172.28.160.1",
    "192.168.2.173",
  ],
  output: 'standalone',
};

export default nextConfig;
