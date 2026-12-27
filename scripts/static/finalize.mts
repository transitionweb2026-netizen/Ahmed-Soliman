/*
 * Files the static host needs besides the pages Next.js writes:
 * the Hostinger .htaccess files, the "/" language entry page and the branded
 * 404 page.
 */
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PRODUCTION_SITE_URL } from "../../lib/cms/strict";

/** Route of the branded not-found page rendered for the export only (see build-static.mts); removed after copying. */
export const NOT_FOUND_ROUTE = "static-not-found";

/** deploy/hostinger/public_html/** (the .htaccess files) → out/. */
export function copyHostingFiles(root: string, out: string): void {
  cpSync(path.join(root, "deploy", "hostinger", "public_html"), out, { recursive: true });
}

/**
 * out/index.html: on Hostinger the .htaccess redirects "/" to /ar/ or /en/
 * (by the language cookie). This page does the same where rewrites are off.
 * It carries the same site icon links as the home pages.
 */
export function writeEntryPage(out: string): void {
  const arabicHome = readFileSync(path.join(out, "ar", "index.html"), "utf8");
  const title = /<title>([^<]*)<\/title>/i.exec(arabicHome)?.[1] ?? "";
  const iconLinks = arabicHome.match(/<link\b[^>]*\brel="(?:icon|shortcut icon|apple-touch-icon)"[^>]*>/gi) ?? [];
  if (!iconLinks.length) throw new Error("[static-export] The Arabic home page has no site icon links to copy to the entry page.");
  const site = PRODUCTION_SITE_URL;
  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
${iconLinks.join("\n")}
<link rel="canonical" href="${site}/ar/">
<link rel="alternate" hreflang="ar" href="${site}/ar/">
<link rel="alternate" hreflang="en" href="${site}/en/">
<link rel="alternate" hreflang="x-default" href="${site}/ar/">
<script>location.replace((/(?:^|;\\s*)NEXT_LOCALE=en(?:;|$)/.test(document.cookie) ? "/en/" : "/ar/") + location.search + location.hash);</script>
<meta http-equiv="refresh" content="0; url=/ar/">
</head>
<body>
<p><a href="/ar/" hreflang="ar">العربية</a> · <a href="/en/" hreflang="en" lang="en">English</a></p>
</body>
</html>
`;
  writeFileSync(path.join(out, "index.html"), html);
}

/**
 * out/404.html: the site's own not-found page (Arabic, the default language),
 * rendered at /ar/static-not-found/ for this purpose, then removed as a route.
 *
 * The host serves this file for every unknown address, so it is kept as plain
 * HTML and CSS: its scripts are removed (they would start the app for the
 * helper route, not for the address in the browser), and links to the helper
 * route point to the home pages instead. Header, footer, styles and the
 * "back to home" button stay; only script-driven extras (the phone menu
 * button, animations) do not run on this page.
 */
export function notFoundHtml(rendered: string): string {
  return rendered
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<link\b[^>]*\brel="(?:preload|modulepreload)"[^>]*\bas="script"[^>]*>/gi, "")
    .replace(/<link\b[^>]*\bas="script"[^>]*\brel="(?:preload|modulepreload)"[^>]*>/gi, "")
    .replace(/<link\b[^>]*\brel="modulepreload"[^>]*>/gi, "")
    .replace(new RegExp(`/(ar|en)/${NOT_FOUND_ROUTE}/`, "g"), "/$1/");
}

export function writeNotFoundPage(out: string): void {
  const source = path.join(out, "ar", NOT_FOUND_ROUTE, "index.html");
  if (!existsSync(source)) throw new Error(`[static-export] The not-found page was not rendered (${source}).`);
  writeFileSync(path.join(out, "404.html"), notFoundHtml(readFileSync(source, "utf8")));
  for (const locale of ["ar", "en"]) rmSync(path.join(out, locale, NOT_FOUND_ROUTE), { recursive: true, force: true });
  // Next.js's own plain not-found page, written as folders (/404/, /_not-found/): replaced by 404.html.
  for (const folder of ["404", "_not-found"]) rmSync(path.join(out, folder), { recursive: true, force: true });
  // The helper route in the build's route list (read by the Pages Router only).
  const staticDir = path.join(out, "_next", "static");
  for (const build of existsSync(staticDir) ? readdirSync(staticDir) : []) {
    const manifest = path.join(staticDir, build, "_ssgManifest.js");
    if (existsSync(manifest)) {
      writeFileSync(manifest, readFileSync(manifest, "utf8").replace(new RegExp(`,?"\\\\u002F\\[locale\\]\\\\u002F${NOT_FOUND_ROUTE}"`, "g"), ""));
    }
  }
}

/**
 * Next.js writes each page's per-segment navigation data in nested folders
 * (/ar/services/prp/__next.$d$locale/services/$d$slug/__PAGE__.txt), while the
 * browser requests the same file by a dotted name
 * (/ar/services/prp/__next.$d$locale.services.$d$slug.__PAGE__.txt). A static
 * host has no rewrite for that, so every prefetch 404s. Adds the dotted copies
 * next to the folders; the nested files stay. Returns the number of copies.
 */
export function addFlatSegmentPayloads(out: string): number {
  let copies = 0;
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith("__next.")) {
        for (const file of listFilesUnder(full)) {
          const flat = path.join(dir, [entry.name, ...file.split("/")].join("."));
          if (!existsSync(flat)) {
            cpSync(path.join(full, ...file.split("/")), flat);
            copies++;
          }
        }
      } else if (entry.name !== "_next" && entry.name !== "media" && entry.name !== "fonts" && entry.name !== "images") {
        visit(full);
      }
    }
  };
  visit(out);
  return copies;
}

function listFilesUnder(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFilesUnder(full, base) : [path.relative(base, full).split(path.sep).join("/")];
  });
}
