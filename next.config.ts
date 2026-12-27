import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["max-account-api", "@cursor/sdk"],
};

export default nextConfig;
