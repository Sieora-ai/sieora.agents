import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: ["@prisma/client", "prisma", "@aws-sdk/client-bedrock-runtime"],
};

export default nextConfig;
