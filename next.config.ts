import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Form-source uploads (TASK-021) go through a server action as
      // multipart form data: 10 MB file cap + multipart overhead headroom.
      bodySizeLimit: "12mb",
    },
  },
};

export default nextConfig;
