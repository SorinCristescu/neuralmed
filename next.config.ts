import type { NextConfig } from "next";
import { createMDX } from "fumadocs-mdx/next";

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

// Documentație (docs/plans/documentatie.md): the in-app docs are MDX under
// content/docs, compiled at build time through the fumadocs-mdx macro
// (src/lib/docs/source.ts). The macro loader only runs on modules that import
// "fumadocs-mdx/macro", so the default include costs nothing elsewhere.
const withMDX = createMDX();

export default withMDX(nextConfig);
