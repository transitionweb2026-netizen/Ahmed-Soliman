/*
 * The static build's plumbing: the public-only build copy, the image list,
 * the environment handed to `next build`, the 404/entry pages and .htaccess.
 */
import { fake, FAKE_SUPABASE_URL, healthyCms, MEDIA_ID, resetFake } from "./support/fake-supabase";
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import * as data from "../lib/cms/data";
import { collectPublicImages, GETTER_CALLS } from "../scripts/static/collect-images.mts";
import { buildEnv, publicEnvLines, readPublicEnv } from "../scripts/static/env.mts";
import { notFoundHtml, writeEntryPage } from "../scripts/static/finalize.mts";
import { commonAncestor, createWorkspace, isExcluded, projectFiles, removeWorkspace } from "../scripts/static/workspace.mts";

const root = process.cwd();
const temp = (prefix: string) => mkdtempSync(path.join(os.tmpdir(), prefix));

describe("public-only build copy", () => {
  it("leaves out the admin CMS, proxy.ts, route handlers and admin-only modules", () => {
    for (const file of ["app/admin/actions.ts", "app/admin/(cms)/page.tsx", "components/admin/AdminShell.tsx", "proxy.ts", "lib/supabase/proxy.ts", "lib/supabase/server.ts", "app/api/og/route.tsx", "lib/cms/admin.ts", "tests/x.test.ts"]) {
      assert.equal(isExcluded(file), true, file);
    }
    for (const file of ["app/[locale]/page.tsx", "app/sitemap.ts", "components/layout/Navbar.tsx", "lib/cms/data.ts", "lib/supabase/public.ts", "public/icon.svg"]) {
      assert.equal(isExcluded(file), false, file);
    }
  });

  it("never copies ignored files such as .env.local", () => {
    const files = projectFiles(root);
    assert.ok(files.includes("app/[locale]/layout.tsx"));
    assert.ok(!files.some((file) => /(^|\/)\.env/.test(file) && file !== ".env.example"), "no .env files");
  });

  it("builds a copy without admin code, marks routes static there only, and removes it safely", () => {
    const dir = path.join(temp("static-ws-"), "workspace");
    const workspace = createWorkspace(root, dir);
    try {
      for (const part of ["proxy.ts", "app/admin", "app/api", "components/admin", "lib/supabase/server.ts", ".env.local"]) {
        assert.equal(existsSync(path.join(dir, part)), false, part);
      }
      assert.ok(existsSync(path.join(dir, "app", "[locale]", "page.tsx")));
      for (const file of ["og-dr-ahmed-soliman.jpg", "favicon.ico", "icon-192.png", "apple-touch-icon.png", "images/logo-mark.webp"]) {
        assert.ok(existsSync(path.join(dir, "public", file)), `site file public/${file}`);
      }
      assert.match(readFileSync(path.join(dir, "app", "[locale]", "layout.tsx"), "utf8"), /export const dynamicParams = false;/);
      assert.match(readFileSync(path.join(dir, "app", "sitemap.ts"), "utf8"), /export const dynamic = "force-static";/);
      assert.match(readFileSync(path.join(dir, "app", "robots.ts"), "utf8"), /export const dynamic = "force-static";/);
      // The project's own files are untouched.
      assert.doesNotMatch(readFileSync(path.join(root, "app", "[locale]", "layout.tsx"), "utf8"), /export const dynamicParams/);
      assert.doesNotMatch(readFileSync(path.join(root, "app", "sitemap.ts"), "utf8"), /force-static/);
      assert.ok(lstatSync(path.join(dir, "node_modules")).isSymbolicLink());
      assert.ok(path.relative(workspace.turbopackRoot, dir).split(path.sep)[0] !== "..");
    } finally {
      removeWorkspace(dir);
    }
    assert.equal(existsSync(dir), false);
    assert.ok(existsSync(path.join(root, "node_modules", "next", "package.json")), "the project's node_modules are intact");
  });

  it("refuses to build where Next.js would pick up a proxy/middleware file above the copy", () => {
    const parent = temp("static-ws-guard-");
    writeFileSync(path.join(parent, "middleware.ts"), "export {}");
    const dir = path.join(parent, "workspace");
    try {
      assert.throws(() => createWorkspace(root, dir), /middleware\.ts would be built into the static site/);
    } finally {
      removeWorkspace(dir);
    }
  });

  it("finds the closest common folder", () => {
    const a = path.join(os.tmpdir(), "x", "workspace");
    assert.equal(commonAncestor(a, path.join(os.tmpdir(), "y", "node_modules")), os.tmpdir());
    assert.equal(commonAncestor(a, a), a);
  });
});

describe("image list (same getters as the pages)", () => {
  afterEach(() => {
    delete process.env.STATIC_EXPORT;
    delete process.env.STATIC_MEDIA_COLLECT;
  });

  it("decides for every export of lib/cms/data.ts how it is collected", () => {
    assert.deepEqual(Object.keys(data).sort(), Object.keys(GETTER_CALLS).sort());
  });

  it("lists the CMS images with their roles, and leaves videos out", async () => {
    process.env.STATIC_EXPORT = "1";
    process.env.STATIC_MEDIA_COLLECT = "1";
    const tables = healthyCms();
    const url = (file: string) => `${FAKE_SUPABASE_URL}/storage/v1/object/public/images/${file}`;
    tables.media.push(
      { id: "fav", public_url: url("favicon.png"), mime_type: "image/png" },
      { id: "clip", public_url: url("clip.mp4"), mime_type: "video/mp4" },
      { id: "unused", public_url: url("unused.jpg"), mime_type: "image/jpeg" },
      { id: "card", public_url: url("card.jpg"), mime_type: "image/jpeg" },
    );
    tables.site_settings[0] = { ...tables.site_settings[0], favicon_id: "fav", default_og_image_id: "card" };
    tables.videos = [{ id: "v", video_id: "clip", poster_id: MEDIA_ID }];
    resetFake(tables);
    const images = await collectPublicImages(FAKE_SUPABASE_URL);
    // Page photos get no social card of their own: without a CMS OG image the site's og-dr-ahmed-soliman.jpg is used.
    assert.deepEqual(images, [
      { url: url("card.jpg"), mime: "image/jpeg", roles: ["og"] },
      { url: url("favicon.png"), mime: "image/png", roles: ["original"] },
      { url: url("hero.jpg"), mime: "image/jpeg", roles: [] },
    ]);
  });

  it("fails like the build when the CMS is not ready", async () => {
    process.env.STATIC_EXPORT = "1";
    process.env.STATIC_MEDIA_COLLECT = "1";
    resetFake(healthyCms());
    fake.tables.site_settings[0].site_url = "https://ahmed-soliman223.vercel.app";
    await assert.rejects(collectPublicImages(FAKE_SUPABASE_URL), /site_settings\.site_url/);
  });
});

describe("environment of the static build", () => {
  it("reads only the two public Supabase values from .env.local", () => {
    const dir = temp("static-env-");
    writeFileSync(
      path.join(dir, ".env.local"),
      "NEXT_PUBLIC_SUPABASE_URL=https://abcdefghijklmnop.supabase.co\nNEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_x\nSUPABASE_SERVICE_ROLE_KEY=sb_secret_should_never_be_used\nSUPABASE_DB_PASSWORD=database-password-123\n",
    );
    const env = readPublicEnv(dir, {});
    assert.deepEqual(env, { NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnop.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_x" });
    assert.deepEqual(readPublicEnv(dir, { NEXT_PUBLIC_SUPABASE_URL: "https://shell.supabase.co" }).NEXT_PUBLIC_SUPABASE_URL, "https://shell.supabase.co");
  });

  it("parses only the two public lines of the file: secret lines are dropped unparsed", () => {
    const file = "# comment\nSUPABASE_SERVICE_ROLE_KEY=sb_secret_should_never_be_used\nexport NEXT_PUBLIC_SUPABASE_URL=https://a.supabase.co\r\nNEXT_PUBLIC_SUPABASE_URL_OLD=x\n NEXT_PUBLIC_SUPABASE_ANON_KEY = \"sb_publishable_x\"\nSUPABASE_DB_PASSWORD=database-password-123\n";
    const lines = publicEnvLines(file);
    assert.equal(lines, 'export NEXT_PUBLIC_SUPABASE_URL=https://a.supabase.co\n NEXT_PUBLIC_SUPABASE_ANON_KEY = "sb_publishable_x"');
    assert.doesNotMatch(lines, /sb_secret_|database-password|_OLD/);
  });

  it("removes secrets from the environment handed to next build", () => {
    const env = buildEnv(
      { STATIC_EXPORT: "1" },
      { PATH: "/bin", SUPABASE_SERVICE_ROLE_KEY: "x", SUPABASE_DB_PASSWORD: "x", SUPABASE_DB_URL: "x", NEXT_PUBLIC_SUPABASE_ANON_KEY: "pub", STATIC_MEDIA_COLLECT: "1" },
    );
    assert.deepEqual(env, { PATH: "/bin", NEXT_PUBLIC_SUPABASE_ANON_KEY: "pub", STATIC_EXPORT: "1" });
  });
});

describe("files for the static host", () => {
  it("turns the rendered not-found page into a script-free 404.html", () => {
    const rendered =
      '<html><head><link rel="preload" as="script" fetchPriority="low" href="/_next/static/chunks/a.js"/><link rel="stylesheet" href="/_next/static/chunks/a.css"/>' +
      '<script src="/_next/static/chunks/b.js" async=""></script></head><body><a href="/en/static-not-found/">English</a><a href="/ar/">Home</a>' +
      "<script>self.__next_f.push([1,\"x\"])</script></body></html>";
    const html = notFoundHtml(rendered);
    assert.doesNotMatch(html, /<script|as="script"|static-not-found/);
    assert.match(html, /href="\/en\/"/);
    assert.match(html, /rel="stylesheet"/);
  });

  it("writes the / entry page that sends visitors to their language, with the home page's site icon", () => {
    const out = temp("static-entry-");
    mkdirSync(path.join(out, "ar"));
    const icons = '<link rel="icon" href="/favicon.ico" sizes="48x48"/><link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192"/><link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180"/>';
    writeFileSync(path.join(out, "ar", "index.html"), `<html><head><title>د. أحمد سليمان</title><link rel="stylesheet" href="/a.css"/>${icons}</head></html>`);
    writeEntryPage(out);
    const html = readFileSync(path.join(out, "index.html"), "utf8");
    assert.match(html, /<title>د\. أحمد سليمان<\/title>/);
    assert.match(html, /<link rel="canonical" href="https:\/\/aspaincare\.com\/ar\/">/);
    assert.match(html, /NEXT_LOCALE=en/);
    assert.match(html, /<meta http-equiv="refresh" content="0; url=\/ar\/">/);
    assert.ok(html.includes('<link rel="icon" href="/favicon.ico" sizes="48x48"/>\n<link rel="icon" href="/icon-192.png"'), "icon links copied");
    assert.ok(html.includes('<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180"/>'));
    assert.doesNotMatch(html, /stylesheet/);
  });

  it("refuses to write the entry page when the home page has no site icon", () => {
    const out = temp("static-entry-");
    mkdirSync(path.join(out, "ar"));
    writeFileSync(path.join(out, "ar", "index.html"), "<html><head><title>x</title></head></html>");
    assert.throws(() => writeEntryPage(out), /no site icon links/);
  });

  it("ships an .htaccess with HTTPS, 404 handling, caching, and no /admin routing", () => {
    const htaccess = readFileSync(path.join(root, "deploy", "hostinger", "public_html", ".htaccess"), "utf8");
    const rules = htaccess.split("\n").filter((line) => !line.trim().startsWith("#")).join("\n");
    assert.match(rules, /^ErrorDocument 404 \/404\.html$/m);
    assert.match(rules, /^Options -Indexes -MultiViews$/m);
    assert.match(rules, /RewriteCond %\{HTTPS\} !=on[\s\S]*RewriteRule \^ https:\/\/%\{HTTP_HOST\}%\{REQUEST_URI\} \[R=301,L,NE\]/);
    assert.match(rules, /Header set Cache-Control "no-cache"/);
    assert.ok(rules.includes('<FilesMatch "^(og-dr-ahmed-soliman\\.jpg|favicon\\.ico|icon-192\\.png|apple-touch-icon\\.png)$">'), "one-day cache for the site files");
    assert.doesNotMatch(rules, /vercel|\[P[,\]]|ProxyPass/i, "no assumed /admin proxy");
    // HTTPS works on aspaincare.com and www (verified 2026-12-23), so HSTS is on, with the other security headers.
    assert.match(rules, /^\s*Header always set Strict-Transport-Security "max-age=31536000"$/m);
    assert.match(rules, /^\s*Header always set X-Frame-Options "SAMEORIGIN"$/m);
    assert.match(rules, /^\s*Header always set Content-Security-Policy ".*frame-src [^;]*https:\/\/www\.youtube-nocookie\.com[^;]*;.*frame-ancestors 'self'/m);
    const immutable = (dir: string) => readFileSync(path.join(root, "deploy", "hostinger", "public_html", dir, ".htaccess"), "utf8");
    assert.match(immutable("_next/static"), /max-age=31536000, immutable/);
    assert.match(immutable("media"), /max-age=31536000, immutable[\s\S]*sandbox/);
  });
});
