import type { MetadataRoute } from "next";
import { env } from "@/lib/env";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/panel", "/api", "/t/", "/p/", "/acceso/", "/auth", "/onboarding", "/cuenta"] },
    sitemap: `${env.siteUrl}/sitemap.xml`,
  };
}
