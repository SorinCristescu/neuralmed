import type { NextConfig } from "next";
import { createMDX } from "fumadocs-mdx/next";

const nextConfig: NextConfig = {
  // A second local server (Documentație platform captures, npm run
  // docs:dev:platform) builds into its own folder.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // PDF fonts are read from disk at render time (src/lib/pdf/fonts.ts), which
  // the tracer cannot see — include them in every server bundle.
  outputFileTracingIncludes: {
    "/**": ["src/lib/pdf/fonts/**/*"],
  },
  // One address for the site: www.neuralmed.io goes to neuralmed.io, path and
  // query kept. The *.vercel.app addresses keep serving as they are: Twilio,
  // Clerk, Stripe and ElevenLabs call their webhooks there.
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.neuralmed.io" }],
        destination: "https://neuralmed.io/:path*",
        permanent: true,
      },
      // The WhatsApp docs page went with WhatsApp (ADR-0002, ticket #79).
      {
        source: "/documentatie/comunicare-cu-pacientii/whatsapp",
        destination: "/documentatie/comunicare-cu-pacientii",
        permanent: true,
      },
    ];
  },
  experimental: {
    // React <ViewTransition> on route navigations: the patient portal's
    // push/pop and folder-to-person morph (#142, DESIGN.md § 14).
    viewTransition: true,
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
