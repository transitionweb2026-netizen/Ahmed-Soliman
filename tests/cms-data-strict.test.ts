/*
 * lib/cms/data.ts against the fake Supabase (nothing leaves the machine).
 * Strict mode (STATIC_EXPORT=1) must fail instead of using built-in content;
 * normal mode must keep falling back exactly as before.
 */
import { fake, FAKE_SUPABASE_URL, healthyCms, resetFake } from "./support/fake-supabase";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getHero, getSeo, getServices, getSiteData, isCmsLive } from "../lib/cms/data";
import { defaultContent, defaultHeroes, defaultSeo, defaultSite } from "../lib/cms/defaults";
import { StrictCmsError } from "../lib/cms/strict";
import { pageMetadata } from "../lib/seo";

const setCanonical = (page: string, canonical: string) => {
  fake.tables.seo_pages = fake.tables.seo_pages.map((row) => (row.page_key === page ? { ...row, canonical_url: canonical } : row));
};

/** The static build prepares the CMS images first; strict mode serves them from this manifest. */
const HERO_URL = `${FAKE_SUPABASE_URL}/storage/v1/object/public/images/hero.jpg`;
const manifestFile = path.join(mkdtempSync(path.join(os.tmpdir(), "cms-strict-")), "media-manifest.json");
writeFileSync(
  manifestFile,
  JSON.stringify({
    version: 1,
    images: { [HERO_URL]: { src: "/media/hero-0123456789ab.2400w.webp", kind: "responsive", width: 2400, height: 1600, og: "/media/hero-0123456789ab.og.jpg", source: "x", sourceBytes: 1 } },
  }),
);

const quietErrors = (t: { mock: { method: (object: object, name: string, impl: () => void) => unknown } }) =>
  t.mock.method(console, "error", () => {});

describe("strict mode (STATIC_EXPORT=1)", () => {
  beforeEach(() => {
    process.env.STATIC_EXPORT = "1";
    process.env.STATIC_MEDIA_MANIFEST = manifestFile;
    resetFake(healthyCms());
  });
  afterEach(() => {
    delete process.env.STATIC_EXPORT;
    delete process.env.STATIC_MEDIA_MANIFEST;
  });

  it("reads everything from a complete CMS and normalizes the trailing slash", async () => {
    assert.equal(await isCmsLive(), true);
    const site = await getSiteData();
    assert.equal(site.settings.name.en, "Name from the CMS");
    assert.equal(site.settings.url, "https://aspaincare.com");
    assert.equal((await getHero("home")).title.en, "CMS home hero");
    assert.equal((await getHero("home")).image, "/media/hero-0123456789ab.2400w.webp");
    assert.equal((await getSeo("about")).title.en, "CMS about SEO");
    assert.deepEqual((await getServices()).map((s) => s.slug), ["cms-service"]);
  });

  it("fails when Supabase is unreachable, instead of rendering built-in content", async () => {
    fake.unreachable = true;
    await assert.rejects(isCmsLive(), (error: Error) => error instanceof StrictCmsError && /site_settings[\s\S]*fetch failed/.test(error.message));
    await assert.rejects(getSiteData(), StrictCmsError);
    await assert.rejects(getServices(), StrictCmsError);
    await assert.rejects(getHero("home"), StrictCmsError);
  });

  it("fails when the site_settings query fails", async () => {
    fake.failing.add("site_settings");
    await assert.rejects(isCmsLive(), (error: Error) => error instanceof StrictCmsError && /does not exist/.test(error.message));
  });

  it("fails when the site_settings record is missing", async () => {
    fake.tables.site_settings = [];
    await assert.rejects(isCmsLive(), /site_settings record is missing/);
    await assert.rejects(getServices(), /site_settings record is missing/);
  });

  for (const siteUrl of ["", null, "https://www.aspaincare.com", "http://aspaincare.com", "https://aspaincare.com/ar", "https://ahmed-soliman223.vercel.app"]) {
    it(`fails when the CMS website address is ${JSON.stringify(siteUrl)}`, async () => {
      fake.tables.site_settings[0].site_url = siteUrl;
      await assert.rejects(isCmsLive(), /site_settings\.site_url/);
      await assert.rejects(getSiteData(), /site_settings\.site_url/);
    });
  }

  it("fails when a later required query fails (no partial fallback)", async () => {
    fake.failing.add("services");
    await assert.rejects(getServices(), /services/);
  });

  it("fails when contact_info cannot be loaded or is missing", async () => {
    fake.failing.add("contact_info");
    await assert.rejects(getSiteData(), /contact_info/);
    fake.failing.clear();
    fake.tables.contact_info = [];
    await assert.rejects(getSiteData(), /contact_info record is missing/);
  });

  it("fails when a page hero is missing or has no image", async () => {
    fake.tables.heroes = fake.tables.heroes.filter((hero) => hero.page_key !== "about");
    await assert.rejects(getHero("about"), /about page hero is missing/);
    fake.tables.heroes = fake.tables.heroes.map((hero) => (hero.page_key === "home" ? { ...hero, image_id: null } : hero));
    await assert.rejects(getHero("home"), /home page hero has no image/);
  });

  it("fails when a page's SEO settings are missing", async () => {
    fake.tables.seo_pages = [];
    await assert.rejects(getSeo("contact"), /contact page SEO settings are missing/);
  });

  for (const canonical of ["", "/ar/about", "https://aspaincare.com/ar/about"]) {
    it(`passes a safe canonical override to the page metadata: ${JSON.stringify(canonical)}`, async () => {
      setCanonical("about", canonical);
      assert.equal((await getSeo("about")).canonical, canonical);
      const metadata = await pageMetadata("ar", "about");
      // The static export's page URLs end with "/" (pages are folders on the static host).
      assert.equal(metadata.alternates?.canonical, canonical || "/ar/about/");
    });
  }

  for (const canonical of [
    "https://ahmed-soliman223.vercel.app/ar/about",
    "https://aspaincare.com.evil.example/ar/about",
    "http://aspaincare.com/ar/about",
    "//evil.example/ar/about",
    "not a url",
  ]) {
    it(`fails before the page metadata is built for the canonical override ${JSON.stringify(canonical)}`, async () => {
      setCanonical("about", canonical);
      await assert.rejects(getSeo("about"), (error: Error) => error instanceof StrictCmsError && /about page canonical URL override/.test(error.message));
      await assert.rejects(pageMetadata("ar", "about"), StrictCmsError);
    });
  }
});

describe("normal mode (Vercel, local dev) keeps the existing fallback", () => {
  beforeEach(() => {
    delete process.env.STATIC_EXPORT;
    resetFake(healthyCms());
  });

  it("uses the built-in content when Supabase is unreachable", async (t) => {
    quietErrors(t);
    fake.unreachable = true;
    assert.equal(await isCmsLive(), false);
    assert.deepEqual((await getSiteData()).settings.name, defaultSite.settings.name);
    assert.deepEqual((await getServices()).map((s) => s.slug), defaultContent.services.map((s) => s.slug));
  });

  it("uses the built-in content before the CMS is seeded", async () => {
    fake.tables.site_settings = [];
    assert.equal(await isCmsLive(), false);
    assert.deepEqual((await getSiteData()).settings.name, defaultSite.settings.name);
  });

  it("keeps any CMS website address as typed (no production check)", async () => {
    fake.tables.site_settings[0].site_url = "https://ahmed-soliman223.vercel.app/";
    assert.equal((await getSiteData()).settings.url, "https://ahmed-soliman223.vercel.app/");
  });

  it("still tolerates a missing contact_info record", async () => {
    fake.tables.contact_info = [];
    assert.equal((await getSiteData()).contact.phone, "");
  });

  it("passes any canonical override through unchanged (no production check)", async () => {
    setCanonical("about", "https://ahmed-soliman223.vercel.app/ar/about");
    assert.equal((await getSeo("about")).canonical, "https://ahmed-soliman223.vercel.app/ar/about");
    assert.equal((await pageMetadata("ar", "about")).alternates?.canonical, "https://ahmed-soliman223.vercel.app/ar/about");
  });

  it("falls back to the built-in hero and SEO when their rows are missing", async () => {
    fake.tables.heroes = [];
    fake.tables.seo_pages = [];
    assert.deepEqual((await getHero("about")).title, defaultHeroes.about.title);
    assert.deepEqual((await getSeo("about")).title, defaultSeo.about.title);
  });
});
