import type { MetadataRoute } from "next";

const BASE = "https://www.glysmork.com";

// Served at /sitemap.xml: the public pages search engines should index.
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    { url: `${BASE}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${BASE}/signup`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${BASE}/login`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${BASE}/pricing`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${BASE}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${BASE}/refund`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${BASE}/community-guidelines`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${BASE}/grievance`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${BASE}/contact`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
  ];
}
