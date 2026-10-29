import type { MetadataRoute } from "next";

// SEO basics (TASK-086). Only genuinely public, indexable surfaces belong
// here — the app itself is auth-gated and tokenized routes (intake) must
// never be listed. The marketing pages follow the nav (marketing/chrome.tsx).
const MARKETING: { path: string; priority: number }[] = [
  { path: "/scrib-ai", priority: 0.9 },
  { path: "/asistent-virtual", priority: 0.8 },
  { path: "/receptie", priority: 0.8 },
  { path: "/pacienti", priority: 0.8 },
  { path: "/raportare", priority: 0.6 },
  { path: "/pricing", priority: 0.9 },
  { path: "/contact", priority: 0.7 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "https://neuralmed.io";
  return [
    {
      url: base,
      changeFrequency: "weekly",
      priority: 1,
    },
    ...MARKETING.map(({ path, priority }) => ({
      url: `${base}${path}`,
      changeFrequency: "monthly" as const,
      priority,
    })),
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
