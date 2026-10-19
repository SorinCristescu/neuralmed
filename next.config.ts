import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PDF fonts are read from disk at render time (src/lib/pdf/fonts.ts), which
  // the tracer cannot see — include them in every server bundle.
  outputFileTracingIncludes: {
    "/**": ["src/lib/pdf/fonts/**/*"],
  },
  experimental: {
    serverActions: {
      // Form-source uploads (TASK-021) go through a server action as
      // multipart form data: 10 MB file cap + multipart overhead headroom.
      bodySizeLimit: "12mb",
    },
  },
};

export default nextConfig;
