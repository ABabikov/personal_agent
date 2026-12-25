import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["max-account-api"],
  outputFileTracingIncludes: {
    "/api/job-hunter/resume-file": ["./src/lib/features/job-hunter/fonts/NotoSans-Regular.ttf"],
  },
};

export default nextConfig;
