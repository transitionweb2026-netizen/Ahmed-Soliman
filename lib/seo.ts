import type { Metadata } from "next";
import { defaultLocale, locales, localePath, ogLocale, otherLocale, tr, type Locale } from "@/lib/i18n";
import { getSeo, getSiteData } from "@/lib/cms/data";
import type { PageKey, SiteData } from "@/lib/cms/types";
import type { Article, Video } from "@/content/types";

const pagePath = (page: PageKey) => (page === "home" ? "" : `/${page}`);

/** The site's social-sharing image (public/og-dr-ahmed-soliman.jpg), used when the CMS sets none. */
const SITE_OG_IMAGE = { url: "/og-dr-ahmed-soliman.jpg", width: 1200, height: 630, type: "image/jpeg" } as const;

/**
 * Per-page metadata from the CMS SEO settings: title, description, canonical
 * + hreflang alternates, Open Graph and X cards. Empty CMS fields fall back to
 * the global site defaults; the OG image falls back to the site's default OG
 * image in the CMS, then to the site's own image, /og-dr-ahmed-soliman.jpg.
 */
export async function pageMetadata(locale: Locale, page: PageKey): Promise<Metadata> {
  const [seo, site] = await Promise.all([getSeo(page), getSiteData()]);
  const path = pagePath(page);
  const name = tr(site.settings.name, locale);

  const title = tr(seo.title, locale) || name;
  const description = tr(seo.description, locale) || tr(site.settings.seoDescription, locale);
  const ogTitle = tr(seo.ogTitle, locale) || title;
  const ogDescription = tr(seo.ogDescription, locale) || description;
  const cmsOgImage = seo.ogImage || site.settings.defaultOgImage;
  const ogImage = cmsOgImage ? { url: cmsOgImage } : SITE_OG_IMAGE;
  const languages = Object.fromEntries(locales.map((l) => [l, localePath(l, path)]));

  return {
    // Home shows the full site title; other pages get "Page | Name" from the layout template.
    title: page === "home" ? { absolute: tr(site.settings.seoTitle, locale) || title } : title,
    description,
    alternates: {
      canonical: seo.canonical || localePath(locale, path),
      languages: { ...languages, "x-default": localePath(defaultLocale, path) },
    },
    openGraph: {
      type: "website",
      url: localePath(locale, path),
      siteName: name,
      title: ogTitle,
      description: ogDescription,
      locale: ogLocale[locale],
      alternateLocale: ogLocale[otherLocale(locale)],
      images: [{ ...ogImage, alt: ogTitle }],
    },
    twitter: { card: "summary_large_image", title: ogTitle, description: ogDescription, images: [ogImage.url] },
  };
}

/** schema.org Physician + MedicalClinic describing the practice. */
export function physicianSchema(locale: Locale, site: SiteData, image?: string) {
  const { settings, contact, socials } = site;
  return {
    "@context": "https://schema.org",
    "@type": ["Physician", "MedicalClinic"],
    "@id": `${settings.url}/#physician`,
    name: tr(settings.name, locale),
    description: tr(settings.tagline, locale),
    url: `${settings.url}${localePath(locale)}`,
    ...(image ? { image: absoluteUrl(settings.url, image) } : {}),
    telephone: contact.phone,
    email: contact.email,
    // Spine and joint pain (the stated specialty); schema.org has no pain-medicine value.
    medicalSpecialty: "https://schema.org/Musculoskeletal",
    availableLanguage: ["ar", "en"],
    address: { "@type": "PostalAddress", streetAddress: tr(contact.address, locale), addressCountry: "EG" },
    ...(contact.latitude != null && contact.longitude != null
      ? { geo: { "@type": "GeoCoordinates", latitude: contact.latitude, longitude: contact.longitude } }
      : {}),
    sameAs: socials.map((s) => s.url),
  };
}

/** Structured data needs absolute URLs; the static export serves images as local paths ("/media/…"). */
export function absoluteUrl(siteUrl: string, url: string): string {
  return /^https?:\/\//i.test(url) ? url : `${siteUrl.replace(/\/+$/, "")}/${url.replace(/^\/+/, "")}`;
}

export function breadcrumbSchema(siteUrl: string, items: Array<{ name: string; path: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: `${siteUrl}${item.path}`,
    })),
  };
}

/**
 * schema.org VideoObject for a CMS video, from fields already stored for it
 * (title, poster/thumbnail, upload date, the file's own auto-captured
 * duration). Returns null when there isn't enough to describe the video (no
 * title or no poster) rather than inventing anything.
 */
export function videoObjectSchema(video: Video, locale: Locale, siteUrl: string): Record<string, unknown> | null {
  const name = tr(video.title, locale);
  if (!name || !video.poster) return null;
  const description = (video.description && tr(video.description, locale)) || name;
  return {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name,
    description,
    thumbnailUrl: [absoluteUrl(siteUrl, video.poster)],
    ...(video.uploadDate ? { uploadDate: video.uploadDate } : {}),
    ...(video.durationSeconds ? { duration: isoDuration(video.durationSeconds) } : {}),
    ...(video.src ? { contentUrl: absoluteUrl(siteUrl, video.src) } : {}),
    ...(video.youtubeId ? { embedUrl: `https://www.youtube-nocookie.com/embed/${video.youtubeId}` } : {}),
  };
}

/** Seconds → ISO 8601 duration ("PT1M33S"), for VideoObject.duration. */
function isoDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}${s || (!h && !m) ? `${s}S` : ""}`;
}

/**
 * schema.org Article for an article's own page, from its CMS fields only
 * (title, excerpt, photo, publication date, author).
 */
export function articleSchema(article: Article, locale: Locale, site: SiteData, path: string): Record<string, unknown> {
  const siteUrl = site.settings.url;
  const author = (article.author && tr(article.author, locale)) || tr(site.settings.name, locale);
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: tr(article.title, locale),
    description: tr(article.excerpt, locale),
    ...(article.image ? { image: [absoluteUrl(siteUrl, article.image)] } : {}),
    ...(article.date ? { datePublished: article.date } : {}),
    inLanguage: locale,
    url: `${siteUrl}${path}`,
    mainEntityOfPage: `${siteUrl}${path}`,
    author: { "@type": "Person", name: author, url: `${siteUrl}${localePath(locale, "/about")}` },
    publisher: { "@id": `${siteUrl}/#physician` },
  };
}
