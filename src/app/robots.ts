import type { MetadataRoute } from "next";

// SEO basics (TASK-086): index the landing, keep crawlers out of the app,
// auth, tokenized intake links, portal, platform plane, and API.
export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "https://neuralmed.io";
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/intake/",
          "/portal",
          "/dashboard",
          "/patients",
          "/visits",
          "/schedule",
          "/appointments",
          "/forms",
          "/reports",
          "/onboarding",
          "/notifications",
          "/medications",
          "/account",
          "/profile",
          "/platform",
          "/dev/",
        ],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
