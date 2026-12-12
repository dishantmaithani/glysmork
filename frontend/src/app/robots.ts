import type { MetadataRoute } from "next";

// Served at /robots.txt: lets search engines index the public pages,
// keeps them out of private, logged-in areas, and points them to the sitemap.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin", "/analytics", "/chat", "/dashboard", "/discovery", "/friends",
        "/messages", "/onboarding", "/profile", "/video-match", "/wallet", "/improve",
      ],
    },
    sitemap: "https://www.glysmork.com/sitemap.xml",
    host: "https://www.glysmork.com",
  };
}
