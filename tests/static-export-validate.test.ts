/* The export validator (scripts/static/validate-export.mts) on a small generated export. */
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { expectedRoutes, validateExport } from "../scripts/static/validate-export.mts";

const SITE = "https://aspaincare.com";
const SUPABASE = "https://abcdefghijklmnop.supabase.co";
const IMAGE = "/media/hero-0123456789ab.640w.webp";

function page(route: string): string {
  const [, locale, slug = ""] = route.split("/");
  const suffix = slug ? `${slug}/` : "";
  const text = "محتوى الصفحة من نظام إدارة المحتوى ".repeat(10);
  const ld = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/${locale}/` }] };
  return `<!DOCTYPE html><html lang="${locale}" dir="${locale === "ar" ? "rtl" : "ltr"}"><head><title>Page</title>
<link rel="canonical" href="${SITE}${route}"/>
<link rel="alternate" hrefLang="ar" href="${SITE}/ar/${suffix}"/><link rel="alternate" hrefLang="en" href="${SITE}/en/${suffix}"/><link rel="alternate" hrefLang="x-default" href="${SITE}/ar/${suffix}"/>
<meta property="og:url" content="${SITE}${route}"/><meta property="og:image" content="${SITE}/og-dr-ahmed-soliman.jpg"/><meta name="twitter:image" content="${SITE}/og-dr-ahmed-soliman.jpg"/>
<link rel="icon" href="/favicon.ico" sizes="48x48"/><link rel="apple-touch-icon" href="/apple-touch-icon.png"/></head><body><main id="main"><h1>Title</h1><p>${text}</p>
<img alt="" src="${IMAGE}" srcSet="${IMAGE} 640w"/><a href="/${locale}/about/">About</a></main>
<script type="application/ld+json">${JSON.stringify(ld)}</script></body></html>`;
}

/** A complete, valid export; returns its folder. */
function makeExport(): string {
  const out = mkdtempSync(path.join(os.tmpdir(), "static-out-"));
  const write = (file: string, content: string | Buffer) => {
    mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
    writeFileSync(path.join(out, file), content);
  };
  for (const route of expectedRoutes()) {
    write(`${route.slice(1)}index.html`, page(route));
    write(`${route.slice(1)}index.txt`, `1:["$","img",null,{"src":"${IMAGE}"}]`);
  }
  write("index.html", `<!DOCTYPE html><html lang="ar"><head><link rel="icon" href="/favicon.ico" sizes="48x48"/><link rel="canonical" href="${SITE}/ar/"></head><body><a href="/ar/">العربية</a></body></html>`);
  write("404.html", `<!DOCTYPE html><html lang="ar"><head><meta name="robots" content="noindex, nofollow"/></head><body><main><p>404</p></main></body></html>`);
  const urls = expectedRoutes().map((route) => `<url><loc>${SITE}${route}</loc></url>`).join("");
  write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?><urlset>${urls}</urlset>`);
  write("robots.txt", `User-Agent: *\nAllow: /\nDisallow: /admin\n\nHost: ${SITE}\nSitemap: ${SITE}/sitemap.xml\n`);
  write(".htaccess", "ErrorDocument 404 /404.html\n");
  write("og-dr-ahmed-soliman.jpg", Buffer.from([0xff, 0xd8]));
  write("favicon.ico", Buffer.from([0, 0, 1, 0]));
  write("icon-192.png", Buffer.from([0x89, 0x50]));
  write("apple-touch-icon.png", Buffer.from([0x89, 0x50]));
  write(IMAGE.slice(1), Buffer.from([1, 2, 3]));
  write("_next/static/chunks/app.js", 'self.x="/_next/image/";if("localhost"===e.host){}r.createServerReference=function(e,t){}');
  return out;
}

const check = (mutate: (out: string) => void, options = {}) => {
  const out = makeExport();
  mutate(out);
  const report = validateExport(out, { supabaseUrl: SUPABASE, ...options });
  rmSync(out, { recursive: true, force: true });
  return report;
};
const edit = (out: string, file: string, change: (text: string) => string) => writeFileSync(path.join(out, file), change(readFileSync(path.join(out, file), "utf8")));
const expectError = (report: ReturnType<typeof validateExport>, pattern: RegExp) =>
  assert.ok(report.errors.some((e) => pattern.test(e)), `expected an error matching ${pattern}; got:\n${report.errors.join("\n") || "(none)"}`);

describe("validateExport", () => {
  it("passes a complete export (framework strings in JavaScript are not references)", () => {
    const report = check(() => {});
    assert.deepEqual(report.errors, []);
    assert.equal(report.stats.pages, 12);
  });

  it("finds missing pages and pages replaced by a not-found page", () => {
    expectError(check((out) => rmSync(path.join(out, "en", "videos"), { recursive: true })), /Missing page \/en\/videos\//);
    expectError(check((out) => edit(out, "ar/contact/index.html", (t) => t.replace("<title>", '<meta name="robots" content="noindex"/><title>'))), /Page \/ar\/contact\/ is an error \/ not-found page/);
    expectError(check((out) => edit(out, "ar/about/index.html", (t) => t.replace(/<p>[^<]*<\/p>/, "<p>Soon</p>"))), /\/ar\/about\/ has almost no content/);
  });

  it("finds admin files, server actions and request-time features", () => {
    expectError(check((out) => (mkdirSync(path.join(out, "admin")), writeFileSync(path.join(out, "admin", "index.html"), "x"))), /Admin file in the export: admin\/index\.html/);
    expectError(check((out) => appendFileSync(path.join(out, "_next/static/chunks/app.js"), `(0,r.createServerReference)("${"7f".repeat(21)}",r.callServer)`)), /server action/);
    expectError(check((out) => edit(out, "en/index.html", (t) => t.replace("/og-dr-ahmed-soliman.jpg", "/api/og"))), /\/api\/og/);
    expectError(check((out) => edit(out, "ar/index.txt", (t) => `${t}/_next/image?url=x`)), /\/_next\/image/);
    expectError(check((out) => edit(out, "ar/index.html", (t) => t.replace("<main", '<a href="http://localhost:3000/x">x</a><main'))), /localhost/);
  });

  it("finds the placeholder and Vercel domains and placeholder photos", () => {
    expectError(check((out) => edit(out, "en/about/index.html", (t) => t.replace("<main", "<p>drahmedsoliman.com</p><main"))), /placeholder domain drahmedsoliman\.com/);
    expectError(check((out) => edit(out, "sitemap.xml", (t) => t.replace("</urlset>", "<!-- ahmed-soliman223.vercel.app --></urlset>"))), /Vercel \(preview\) domain/);
    expectError(check((out) => edit(out, "ar/index.html", (t) => t.replace(IMAGE, "https://images.unsplash.com/photo-1"))), /Unsplash/);
  });

  it("finds secrets without printing them", () => {
    const secret = "super-secret-database-password-123";
    const report = check((out) => appendFileSync(path.join(out, "_next/static/chunks/app.js"), `"${secret}"`), { secrets: [secret] });
    expectError(report, /contains the value of a secret setting/);
    assert.ok(!report.errors.join("\n").includes(secret));
    const serviceRole = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role: "service_role", iss: "supabase" })).toString("base64url")}.c2lnbmF0dXJlLXZhbHVl`;
    expectError(check((out) => appendFileSync(path.join(out, "_next/static/chunks/app.js"), `"${serviceRole}"`)), /service-role key/);
    expectError(check((out) => appendFileSync(path.join(out, "_next/static/chunks/app.js"), '"sb_secret_abcdefghijk"')), /Supabase secret key/);
  });

  it("finds CMS images that are still Supabase URLs, and referenced files that are missing", () => {
    const remote = `${SUPABASE}/storage/v1/object/public/images/hero.jpg`;
    expectError(check((out) => edit(out, "en/index.txt", (t) => t.replace(IMAGE, remote))), /still uses a Supabase image/);
    expectError(check((out) => rmSync(path.join(out, IMAGE.slice(1)))), /references \/media\/hero-0123456789ab\.640w\.webp, which is not in the export/);
    expectError(check((out) => edit(out, "en/about/index.html", (t) => t.replace('href="/en/about/"', 'href="/en/missing/"'))), /references \/en\/missing\//);
  });

  it("checks canonical, hreflang, Open Graph and structured-data URLs", () => {
    expectError(check((out) => edit(out, "ar/about/index.html", (t) => t.replace(`canonical" href="${SITE}/ar/about/"`, 'canonical" href="https://ahmed-soliman223.vercel.app/ar/about"'))), /canonical .* is not one of the site's page URLs/);
    expectError(check((out) => edit(out, "en/index.html", (t) => t.replace(`hrefLang="en" href="${SITE}/en/"`, `hrefLang="en" href="${SITE}/en"`))), /hreflang en is https:\/\/aspaincare\.com\/en, expected https:\/\/aspaincare\.com\/en\//);
    expectError(check((out) => edit(out, "ar/videos/index.html", (t) => t.replace(`og:url" content="${SITE}/ar/videos/"`, `og:url" content="${SITE}/ar/videos"`))), /og:url/);
    expectError(check((out) => edit(out, "ar/index.html", (t) => t.replace(`og:image" content="${SITE}/og-dr-ahmed-soliman.jpg"`, `og:image" content="${SITE}/media/missing.og.jpg"`))), /og:image .* is not in the export/);
    expectError(check((out) => edit(out, "en/index.html", (t) => t.replace(`"item":"${SITE}/en/"`, '"item":"https://example.org/en/"'))), /structured data item https:\/\/example\.org\/en\/ is not on/);
  });

  it("checks the sitemap and robots.txt", () => {
    expectError(check((out) => edit(out, "sitemap.xml", (t) => t.replace(`${SITE}/ar/about/`, `${SITE}/ar/about`))), /sitemap\.xml lists https:\/\/aspaincare\.com\/ar\/about,/);
    expectError(check((out) => edit(out, "robots.txt", (t) => t.replace(`${SITE}/sitemap.xml`, "https://old.example/sitemap.xml"))), /robots\.txt does not point to/);
  });

  it("requires the 404 page, the entry page, the Hostinger .htaccess, the social card and the site icon files", () => {
    for (const file of ["404.html", "index.html", ".htaccess", "robots.txt", "sitemap.xml", "og-dr-ahmed-soliman.jpg", "favicon.ico", "icon-192.png", "apple-touch-icon.png"]) {
      expectError(check((out) => rmSync(path.join(out, file))), new RegExp(`Missing ${file.replace(".", "\\.")}`));
    }
    expectError(check((out) => edit(out, "404.html", (t) => t.replace(/<meta name="robots"[^>]*>/, ""))), /404\.html is not marked noindex/);
  });

  it("requires a site icon link on every page and on the entry page", () => {
    const noIcon = (t: string) => t.replace(/<link rel="icon"[^>]*>/, "");
    expectError(check((out) => edit(out, "en/contact/index.html", noIcon)), /Page \/en\/contact\/ has no site icon/);
    expectError(check((out) => edit(out, "index.html", noIcon)), /index\.html has no site icon/);
    expectError(check((out) => edit(out, "ar/index.html", (t) => t.replace('href="/favicon.ico"', 'href="/missing.ico"'))), /references \/missing\.ico, which is not in the export/);
  });
});
