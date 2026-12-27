/*
 * Checks a static export (out/) before it may be published:
 *
 *   node --import tsx scripts/static/validate-export.mts [out]
 *
 * - all 12 pages (ar/en × 6) exist and are real pages, not 404s or placeholders
 * - no admin page or bundle, server action, /api/og, /_next/image, localhost,
 *   placeholder or Vercel domain, Unsplash placeholder photo
 * - no service-role key or other secret
 * - every local file the pages reference exists; CMS images are the optimized
 *   local files (no Supabase image URL left)
 * - the social card and site icon files exist, and every page links a site icon
 * - canonical, hreflang, Open Graph, structured data, sitemap and robots use
 *   https://aspaincare.com with the exported (trailing-slash) page URLs
 *
 * Exits with 1 and lists every problem when something is wrong.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PRODUCTION_SITE_URL } from "../../lib/cms/strict";
import { pageKeys } from "../../lib/cms/types";
import type { MediaManifest } from "../../lib/static-export/media-names";
import { readPublicEnv } from "./env.mts";

export const LOCALES = ["ar", "en"] as const;

/** "/ar/", "/ar/about/", … : the 12 public pages. */
export function expectedRoutes(): string[] {
  return LOCALES.flatMap((locale) => pageKeys.map((page) => (page === "home" ? `/${locale}/` : `/${locale}/${page}/`)));
}

export type ValidationOptions = {
  siteUrl?: string;
  /** The image manifest of this build: its Supabase URLs must not appear in the output. */
  manifest?: MediaManifest | null;
  supabaseUrl?: string;
  /**
   * Extra values that must not appear, never printed. The builds pass none: they never read secret
   * values. Supabase secret keys are found by their format (sb_secret_…, service_role JWT) anyway.
   */
  secrets?: string[];
};

export type ValidationReport = {
  errors: string[];
  warnings: string[];
  routes: string[];
  stats: { files: number; bytes: number; mediaFiles: number; mediaBytes: number; pages: number };
};

const TEXT_FILE = /\.(html|txt|xml|js|mjs|css|json|webmanifest)$|(^|\/)\.htaccess$/i;
/** Pages, navigation payloads, sitemap/robots and styles: everything except the framework's JavaScript. */
const CONTENT_FILE = /\.(html|txt|xml|css)$/i;

/**
 * Text that must never be in the export. "content" patterns are checked in
 * pages, payloads, sitemap, robots and CSS; "all" patterns in JavaScript too.
 * (The Next.js runtime itself contains strings such as "/_next/image/" in its
 * default image settings and a "localhost" check in its URL parser; those are
 * not references, so JavaScript is checked for real usage only.)
 */
const FORBIDDEN: Array<{ pattern: RegExp; what: string; where: "all" | "content" }> = [
  { pattern: /\/api\/og\b/, what: "the dynamic /api/og image (Vercel only)", where: "all" },
  { pattern: /\/_next\/image\b/, what: "the Next.js image optimizer URL (/_next/image)", where: "content" },
  { pattern: /\blocalhost\b|\b127\.0\.0\.1\b|\b0\.0\.0\.0\b/, what: "a localhost address", where: "content" },
  { pattern: /\bhttps?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)\b/, what: "a localhost URL", where: "all" },
  { pattern: /drahmedsoliman\.com/i, what: "the placeholder domain drahmedsoliman.com", where: "all" },
  { pattern: /[a-z0-9-]+\.vercel\.app/i, what: "a Vercel (preview) domain", where: "all" },
  { pattern: /images\.unsplash\.com/i, what: "a built-in placeholder photo (Unsplash)", where: "all" },
  { pattern: /\bexample\.(com|org|net)\b/i, what: "a placeholder example.* address", where: "content" },
  // A real server action: a call with its action ID (the runtime's own definition has none).
  { pattern: /createServerReference\)?\(\s*["'][0-9a-f]{40,}["']|\$\$RSC_SERVER_ACTION/, what: "a server action (not available on static hosting)", where: "all" },
  { pattern: /\[project\]\/(app\/admin|components\/admin|proxy\.ts)|app\/admin\/(\(cms\)|login|actions)/, what: "admin CMS code", where: "all" },
  { pattern: /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_DB_PASSWORD|SUPABASE_DB_URL/, what: "the name of a server-only secret setting", where: "all" },
  { pattern: /sb_secret_[A-Za-z0-9_-]{6,}/, what: "a Supabase secret key (sb_secret_…)", where: "all" },
  { pattern: /static-not-found/, what: "a reference to the 404 helper route", where: "all" },
];

/** The page as a visitor sees it: without inline scripts (Next embeds every boundary, including not-found, there). */
const visibleHtml = (html: string) => html.replace(/<script\b[\s\S]*?<\/script>/gi, "");
const NOT_FOUND_MARKERS = /This page could not be found|<meta name="robots" content="noindex/i;

const JWT = /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;

function walk(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join("/")];
  });
}

const attr = (tag: string, name: string): string | null => {
  const match = new RegExp(`\\s${name}=("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return match ? decodeEntities(match[2] ?? match[3] ?? "") : null;
};

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

const tags = (html: string, name: string) => html.match(new RegExp(`<${name}\\b[^>]*>`, "gi")) ?? [];

/** Local URL → file in out/ ("/ar/about/" → ar/about/index.html), or null when it does not exist. */
function localFile(out: string, url: string): string | null {
  const clean = decodeURIComponent(url.split(/[?#]/)[0]);
  if (!clean.startsWith("/") || clean.startsWith("//")) return null;
  const rel = clean.endsWith("/") ? `${clean}index.html` : clean;
  const file = path.join(out, ...rel.split("/").filter(Boolean));
  return existsSync(file) && statSync(file).isFile() ? file : null;
}

/** Folders with a page under /<locale>/articles/ and /<locale>/services/: the per-item pages ("/ar/articles/<slug>/"). */
export function detailRoutes(out: string): string[] {
  const routes: string[] = [];
  for (const locale of LOCALES) {
    for (const section of ["articles", "services"]) {
      const dir = path.join(out, locale, section);
      if (!existsSync(dir)) continue;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory() && existsSync(path.join(dir, entry.name, "index.html"))) routes.push(`/${locale}/${section}/${entry.name}/`);
      }
    }
  }
  return routes.sort();
}

export function validateExport(out: string, options: ValidationOptions = {}): ValidationReport {
  const site = (options.siteUrl ?? PRODUCTION_SITE_URL).replace(/\/+$/, "");
  const errors: string[] = [];
  const warnings: string[] = [];
  const error = (message: string) => errors.push(message);
  const warn = (message: string) => warnings.push(message);
  // The 12 fixed pages, plus each article's and service's own page found in the export (both languages).
  const routes = [...expectedRoutes(), ...detailRoutes(out)];
  const stats = { files: 0, bytes: 0, mediaFiles: 0, mediaBytes: 0, pages: 0 };

  if (!existsSync(out) || !statSync(out).isDirectory()) {
    return { errors: [`The export folder ${out} does not exist.`], warnings, routes, stats };
  }
  const files = walk(out).sort();
  const fileSet = new Set(files);
  for (const file of files) {
    const size = statSync(path.join(out, file)).size;
    stats.files++;
    stats.bytes += size;
    if (file.startsWith("media/") && !file.endsWith(".htaccess")) {
      stats.mediaFiles++;
      stats.mediaBytes += size;
    }
  }

  // ── Required files ──────────────────────────────────────────────────────
  // og-dr-ahmed-soliman.jpg: the social card; favicon.ico (also what Google Search shows), icon-192.png and
  // apple-touch-icon.png: the site icon.
  const siteFiles = ["og-dr-ahmed-soliman.jpg", "favicon.ico", "icon-192.png", "apple-touch-icon.png"];
  for (const required of ["index.html", "404.html", "robots.txt", "sitemap.xml", ".htaccess", ...siteFiles]) {
    if (!fileSet.has(required)) error(`Missing ${required}.`);
  }
  for (const route of routes) {
    if (!fileSet.has(`${route.slice(1)}index.html`)) error(`Missing page ${route} (${route.slice(1)}index.html).`);
    else if (!fileSet.has(`${route.slice(1)}index.txt`)) warn(`${route} has no navigation payload (index.txt); links to it will load the full page.`);
  }

  // ── Nothing that only works on a server / in the admin ─────────────────
  for (const file of files) {
    if (/^(404|_not-found)\//.test(file)) error(`The plain Next.js not-found page is in the export as a page: ${file} (404.html replaces it).`);
    if (/(^|\/)static-not-found(\/|")/.test(file)) error(`The 404 helper route is still in the export: ${file}`);
    if (/(^|\/)admin(\/|$)/i.test(file) && !file.startsWith("media/")) error(`Admin file in the export: ${file}`);
    if (/^api(\/|$)/.test(file)) error(`Route handler output in the export: ${file}`);
  }

  // ── Text scan: forbidden addresses, secrets, Supabase image URLs ───────
  const secrets = (options.secrets ?? []).filter((value) => value.length >= 12);
  const supabaseOrigin = options.supabaseUrl ? options.supabaseUrl.replace(/\/+$/, "") : null;
  const manifestUrls = new Set(Object.keys(options.manifest?.images ?? {}));
  const remoteSupabaseFiles = new Set<string>();
  const texts = new Map<string, string>();
  for (const file of files.filter((f) => TEXT_FILE.test(f))) {
    const text = readFileSync(path.join(out, file), "utf8");
    texts.set(file, text);
    for (const { pattern, what, where } of FORBIDDEN) {
      if (where === "content" && !CONTENT_FILE.test(file)) continue;
      if (pattern.test(text)) error(`${file} contains ${what}.`);
    }
    for (const secret of secrets) if (text.includes(secret)) error(`${file} contains the value of a secret setting.`);
    for (const token of text.match(JWT) ?? []) {
      try {
        const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
        if (claims?.role === "service_role") error(`${file} contains a service-role key.`);
      } catch {
        // not a JWT
      }
    }
    if (supabaseOrigin && text.includes(supabaseOrigin)) {
      for (const match of text.match(new RegExp(`${supabaseOrigin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/[^"'\\s)<>]*`, "g")) ?? []) {
        const url = match.replace(/\\u002F/gi, "/").replace(/[\\,;]+$/, "");
        if (manifestUrls.has(url) || /\/storage\/v1\/object\/public\/.+\.(avif|gif|jpe?g|png|svg|webp|ico|tiff?|bmp|heic)$/i.test(url)) {
          error(`${file} still uses a Supabase image (${url}); CMS images must be the optimized local files.`);
        } else if (/\/storage\/v1\/object\/public\//.test(url)) {
          remoteSupabaseFiles.add(url);
        } else if (!file.endsWith(".js")) {
          warn(`${file} mentions the Supabase project (${url}).`);
        }
      }
    }
  }
  if (remoteSupabaseFiles.size) warn(`${remoteSupabaseFiles.size} non-image CMS file(s) (videos) are still served from Supabase Storage: ${[...remoteSupabaseFiles].slice(0, 5).join(", ")}`);

  // ── Local references: every referenced file exists ─────────────────────
  const checkLocal = (from: string, url: string, what: string) => {
    if (!url || /^(data:|blob:|mailto:|tel:|#|javascript:)/i.test(url)) return;
    let local = url;
    if (/^https?:\/\//i.test(url) || url.startsWith("//")) {
      const parsed = new URL(url, site);
      if (parsed.origin !== site) return void (what === "image" && error(`${from} loads an image from another site: ${url}`));
      local = parsed.pathname + parsed.search + parsed.hash;
    }
    if (!local.startsWith("/")) return;
    if (localFile(out, local)) return;
    const pathname = local.split(/[?#]/)[0];
    if (!pathname.endsWith("/") && localFile(out, `${pathname}/`)) {
      warn(`${from} links to ${url} without the final "/" (one extra redirect).`);
      return;
    }
    error(`${from} references ${url}, which is not in the export.`);
  };

  for (const [file, text] of texts) {
    if (file.endsWith(".css")) {
      for (const match of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) checkLocal(file, match[1], "file");
    }
    if (file.endsWith(".txt") || file.endsWith(".html")) {
      for (const match of text.matchAll(/\/media\/[a-z0-9][a-z0-9.-]*\.(?:webp|jpg|png|gif|svg|ico|avif|tiff|heic)/g)) checkLocal(file, match[0], "image");
    }
    if (!file.endsWith(".html")) continue;
    for (const tag of [...tags(text, "img"), ...tags(text, "source"), ...tags(text, "link"), ...tags(text, "video")]) {
      for (const name of ["src", "poster"]) {
        const value = attr(tag, name);
        if (value) checkLocal(file, value, "image");
      }
      for (const name of ["srcset", "imagesrcset"]) {
        for (const candidate of (attr(tag, name) ?? "").split(",")) {
          const url = candidate.trim().split(/\s+/)[0];
          if (url) checkLocal(file, url, "image");
        }
      }
      const rel = (attr(tag, "rel") ?? "").toLowerCase();
      if (tag.toLowerCase().startsWith("<link") && /\b(icon|preload|stylesheet|apple-touch-icon|manifest)\b/.test(rel)) {
        checkLocal(file, attr(tag, "href") ?? "", attr(tag, "as") === "image" ? "image" : "file");
      }
    }
    for (const tag of tags(text, "a")) checkLocal(file, attr(tag, "href") ?? "", "link");
    for (const tag of tags(text, "script")) checkLocal(file, attr(tag, "src") ?? "", "file");
    for (const match of text.matchAll(/url\((?:&quot;|["'])?(\/[^"')&]+)(?:&quot;|["'])?\)/g)) checkLocal(file, match[1], "image");
  }

  // ── Pages: real content, language, SEO ─────────────────────────────────
  const meta = (html: string, key: string) => {
    for (const tag of tags(html, "meta")) {
      if ((attr(tag, "property") ?? attr(tag, "name")) === key) return attr(tag, "content");
    }
    return null;
  };
  const pageUrl = (route: string) => `${site}${route}`;
  const routeOf = (absolute: string) => (absolute.startsWith(`${site}/`) ? absolute.slice(site.length) : null);

  for (const route of routes) {
    const html = texts.get(`${route.slice(1)}index.html`);
    if (!html) continue;
    stats.pages++;
    const [, locale] = route.split("/");
    const page = route.split("/")[2] || "";
    const where = `Page ${route}`;

    const htmlTag = tags(html, "html")[0] ?? "";
    if (attr(htmlTag, "lang") !== locale) error(`${where}: <html lang> is ${attr(htmlTag, "lang")}, expected ${locale}.`);
    if (attr(htmlTag, "dir") !== (locale === "ar" ? "rtl" : "ltr")) error(`${where}: <html dir> is ${attr(htmlTag, "dir")}.`);
    if (NOT_FOUND_MARKERS.test(visibleHtml(html)) || /NEXT_HTTP_ERROR_FALLBACK;404/.test(html)) error(`${where} is an error / not-found page.`);
    const title = /<title>([^<]*)<\/title>/i.exec(html)?.[1]?.trim();
    if (!title) error(`${where} has no <title>.`);
    if (!tags(html, "link").some((tag) => /(^|\s)icon(\s|$)/i.test(attr(tag, "rel") ?? ""))) error(`${where} has no site icon (<link rel="icon">).`);
    const main = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1] ?? "";
    const mainText = main.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (mainText.length < 200) error(`${where} has almost no content (${mainText.length} characters in <main>).`);

    // Canonical
    const canonicals = tags(html, "link").filter((tag) => attr(tag, "rel") === "canonical").map((tag) => attr(tag, "href"));
    const canonical = canonicals[0] ?? "";
    if (canonicals.length !== 1) error(`${where} has ${canonicals.length} canonical links.`);
    else if (canonical !== pageUrl(route)) {
      const target = routeOf(canonical);
      if (!target || !target.endsWith("/") || !routes.includes(target.split("#")[0])) error(`${where}: canonical ${canonical} is not one of the site's page URLs.`);
      else warn(`${where}: the CMS canonical override points to ${canonical}.`);
    }

    // hreflang alternates
    const alternates = new Map(
      tags(html, "link")
        .filter((tag) => attr(tag, "rel") === "alternate" && (attr(tag, "hreflang") ?? attr(tag, "hrefLang")))
        .map((tag) => [attr(tag, "hreflang") ?? attr(tag, "hrefLang")!, attr(tag, "href")]),
    );
    const suffix = route.slice(`/${locale}/`.length);
    for (const [lang, expected] of [["ar", `${site}/ar/${suffix}`], ["en", `${site}/en/${suffix}`], ["x-default", `${site}/ar/${suffix}`]]) {
      if (alternates.get(lang) !== expected) error(`${where}: hreflang ${lang} is ${alternates.get(lang) ?? "missing"}, expected ${expected}.`);
    }

    // Open Graph / X
    const ogUrl = meta(html, "og:url");
    if (ogUrl !== pageUrl(route)) error(`${where}: og:url is ${ogUrl ?? "missing"}, expected ${pageUrl(route)}.`);
    for (const key of ["og:image", "twitter:image"]) {
      const image = meta(html, key);
      if (!image) error(`${where}: ${key} is missing.`);
      else if (!routeOf(image)) error(`${where}: ${key} ${image} is not on ${site}.`);
      else if (!localFile(out, routeOf(image)!)) error(`${where}: ${key} ${image} is not in the export.`);
      else if (/\.webp$/i.test(image)) warn(`${where}: ${key} is a WebP, which some social networks do not show.`);
    }

    // Structured data
    for (const match of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
      let data: unknown;
      try {
        data = JSON.parse(match[1]);
      } catch {
        error(`${where}: structured data is not valid JSON.`);
        continue;
      }
      const visit = (value: unknown, key = ""): void => {
        if (Array.isArray(value)) return value.forEach((item) => visit(item, key));
        if (value && typeof value === "object") return Object.entries(value).forEach(([k, v]) => visit(v, k));
        if (typeof value !== "string" || !["url", "item", "@id", "image", "logo"].includes(key)) return;
        const target = routeOf(value);
        if (!target) error(`${where}: structured data ${key} ${value} is not on ${site}.`);
        else if (key !== "@id" && !localFile(out, target.split("#")[0])) error(`${where}: structured data ${key} ${value} is not in the export.`);
      };
      visit(data);
    }
  }

  // ── Sitemap and robots ─────────────────────────────────────────────────
  const sitemap = texts.get("sitemap.xml") ?? "";
  const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>|<xhtml:link[^>]*href="([^"]+)"/g)].map((m) => decodeEntities(m[1] ?? m[2]));
  const listed = new Set<string>();
  for (const url of sitemapUrls) {
    const target = routeOf(url);
    if (!target || !routes.includes(target)) error(`sitemap.xml lists ${url}, which is not one of the site's page URLs (${site}/…/ with a final "/").`);
    else listed.add(target);
  }
  if (sitemap && !sitemapUrls.length) error("sitemap.xml lists no pages.");
  const unlisted = routes.filter((route) => !listed.has(route));
  if (sitemap && unlisted.length) warn(`sitemap.xml does not list ${unlisted.join(", ")} (it follows the CMS navigation).`);

  const robots = texts.get("robots.txt") ?? "";
  if (robots && !new RegExp(`^Sitemap: ${site.replace(/[.]/g, "\\.")}/sitemap\\.xml$`, "m").test(robots)) error(`robots.txt does not point to ${site}/sitemap.xml.`);
  for (const match of robots.matchAll(/https?:\/\/[^\s]+/g)) if (!match[0].startsWith(site)) error(`robots.txt mentions ${match[0]}.`);

  // ── Entry page ("/") ───────────────────────────────────────────────────
  const entry = texts.get("index.html") ?? "";
  if (entry && !tags(entry, "link").some((tag) => /(^|\s)icon(\s|$)/i.test(attr(tag, "rel") ?? ""))) error('index.html has no site icon (<link rel="icon">).');

  // ── 404 page ───────────────────────────────────────────────────────────
  const notFound = texts.get("404.html") ?? "";
  if (notFound && /This page could not be found/.test(visibleHtml(notFound))) warn("404.html is the plain Next.js page, not the branded one.");
  if (notFound && !/<meta name="robots" content="noindex/i.test(notFound)) error("404.html is not marked noindex.");

  return { errors, warnings, routes, stats };
}

export function printReport(report: ValidationReport, log = console.log): void {
  const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  log(`Export: ${report.stats.files} files, ${mb(report.stats.bytes)}; ${report.stats.pages}/${report.routes.length} pages; ${report.stats.mediaFiles} image files (${mb(report.stats.mediaBytes)}).`);
  for (const warning of report.warnings) log(`  warning: ${warning}`);
  for (const message of report.errors) log(`  ERROR: ${message}`);
  log(report.errors.length ? `Validation FAILED with ${report.errors.length} error(s).` : "Validation passed.");
}

// Command line: node --import tsx scripts/static/validate-export.mts [out]
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const out = path.resolve(process.argv[2] ?? path.join(root, "out"));
  const manifestFile = path.join(root, ".static-export", "media-manifest.json");
  const report = validateExport(out, {
    manifest: existsSync(manifestFile) ? (JSON.parse(readFileSync(manifestFile, "utf8")) as MediaManifest) : null,
    supabaseUrl: readPublicEnv(root).NEXT_PUBLIC_SUPABASE_URL || undefined,
  });
  printReport(report);
  process.exitCode = report.errors.length ? 1 : 0;
}
