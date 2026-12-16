import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3", "node-cron"],
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
};

export default nextConfig;
