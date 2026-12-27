import type { MetadataRoute } from "next";
import { locales, localePath } from "@/lib/i18n";
import { getArticles, getSiteData } from "@/lib/cms/data";
import { getServiceEntries, serviceDetailPath } from "@/lib/services";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [site, articles, services] = await Promise.all([getSiteData(), getArticles(), getServiceEntries()]);
  const base = site.settings.url;
  const today = new Date().toISOString().slice(0, 10);
  // Pages in the CMS navigation (internal links only), plus Home.
  const paths = ["", ...site.nav.map((n) => n.path).filter((p) => p.startsWith("/") && p !== "/")];

  const entry = (path: string, lastModified: string, priority: number) =>
    locales.map((locale) => ({
      url: `${base}${localePath(locale, path)}`,
      lastModified,
      changeFrequency: "monthly" as const,
      priority,
      alternates: {
        languages: Object.fromEntries(locales.map((l) => [l, `${base}${localePath(l, path)}`])),
      },
    }));

  return [
    ...[...new Set(paths)].flatMap((path) =>
      entry(path, path === "/articles" && articles[0]?.date ? articles[0].date : today, path ? 0.8 : 1),
    ),
    // Each service's / treatment's and each article's own page.
    ...services.flatMap(({ item }) => entry(serviceDetailPath(item.slug), today, 0.7)),
    ...articles.flatMap((article) => entry(`/articles/${article.slug}`, article.date || today, 0.6)),
  ];
}
