import type { MetadataRoute } from "next";

// SEO basics (TASK-086). Only genuinely public, indexable surfaces belong
// here — the app itself is auth-gated and tokenized routes (intake) must
// never be listed.
export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "https://neuralmed.ro";
  return [
    {
      url: base,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${base}/demo`,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${base}/sign-in`,
      changeFrequency: "monthly",
      priority: 0.3,
    },
  ];
}
