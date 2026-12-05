/*
 * lib/cms/data.ts and lib/seo.ts in the static export: CMS images become the
 * prepared local files; videos stay on Supabase; social cards and the favicon
 * use their own variants. Normal builds are unchanged. (Fake Supabase only.)
 */
import { fake, FAKE_SUPABASE_URL, healthyCms, MEDIA_ID, PAGE_KEYS, resetFake } from "./support/fake-supabase";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getAllSections, getHero, getSeo, getSiteData, getVideos } from "../lib/cms/data";
import { StrictCmsError } from "../lib/cms/strict";
import { pageMetadata, physicianSchema } from "../lib/seo";

const storage = (file: string) => `${FAKE_SUPABASE_URL}/storage/v1/object/public/images/${file}`;
const IDS = { favicon: "m-favicon", svg: "m-svg", video: "m-video", unprepared: "m-unprepared" };
const HERO = "/media/hero-0123456789ab.2400w.webp";

const dir = mkdtempSync(path.join(os.tmpdir(), "static-media-"));
const manifestFile = path.join(dir, "media-manifest.json");
writeFileSync(
  manifestFile,
  JSON.stringify({
    version: 1,
    images: {
      [storage("hero.jpg")]: { src: HERO, kind: "responsive", width: 2400, height: 1600, og: "/media/hero-0123456789ab.og.jpg", source: "x", sourceBytes: 1 },
      [storage("favicon.png")]: { src: "/media/favicon-0123456789ab.64w.webp", kind: "responsive", width: 64, height: 64, original: "/media/favicon-0123456789ab.png", source: "x", sourceBytes: 1 },
      [storage("logo.svg")]: { src: "/media/logo-0123456789ab.svg", kind: "original", width: 24, height: 24, source: "x", sourceBytes: 1 },
    },
  }),
);

function cms() {
  const tables = healthyCms();
  tables.media.push(
    { id: IDS.favicon, public_url: storage("favicon.png"), alt_ar: "", alt_en: "", mime_type: "image/png", duration_seconds: null },
    { id: IDS.svg, public_url: storage("logo.svg"), alt_ar: "", alt_en: "", mime_type: "image/svg+xml", duration_seconds: null },
    { id: IDS.video, public_url: storage("clip.mp4"), alt_ar: "", alt_en: "", mime_type: "video/mp4", duration_seconds: 42 },
    { id: IDS.unprepared, public_url: storage("new-upload.jpg"), alt_ar: "", alt_en: "", mime_type: "image/jpeg", duration_seconds: null },
  );
  tables.site_settings[0] = { ...tables.site_settings[0], favicon_id: IDS.favicon, default_og_image_id: MEDIA_ID };
  tables.videos = [{ id: "v1", poster_id: MEDIA_ID, video_id: IDS.video, title_en: "Clip" }];
  tables.sections = [{ section_key: "global.cta", image_id: MEDIA_ID, video_id: IDS.video }];
  return tables;
}

describe("static export (STATIC_EXPORT=1) with prepared images", () => {
  beforeEach(() => {
    process.env.STATIC_EXPORT = "1";
    process.env.STATIC_MEDIA_MANIFEST = manifestFile;
    resetFake(cms());
  });
  afterEach(() => {
    for (const key of ["STATIC_EXPORT", "STATIC_MEDIA_MANIFEST", "STATIC_MEDIA_COLLECT"]) delete process.env[key];
  });

  it("serves CMS images from the optimized local files", async () => {
    assert.equal((await getHero("home")).image, HERO);
    const cta = (await getAllSections())["global.cta"];
    assert.equal(cta.image?.url, HERO);
    assert.equal((await getVideos())[0].poster, HERO);
  });

  it("keeps videos on Supabase Storage", async () => {
    assert.equal((await getVideos())[0].src, storage("clip.mp4"));
    assert.equal((await getAllSections())["global.cta"].video?.url, storage("clip.mp4"));
  });

  it("uses the original file for the favicon and the JPEG card for the default OG image", async () => {
    const { settings } = await getSiteData();
    assert.equal(settings.favicon, "/media/favicon-0123456789ab.png");
    assert.equal(settings.defaultOgImage, "/media/hero-0123456789ab.og.jpg");
  });

  it("uses the CMS OG image, else the site's own social card with its size (never the page photo)", async () => {
    const about = await pageMetadata("ar", "about");
    assert.equal((about.openGraph?.images as Array<{ url: string }>)[0].url, "/media/hero-0123456789ab.og.jpg");
    fake.tables.site_settings[0].default_og_image_id = null;
    for (const page of ["home", "about"] as const) {
      const metadata = await pageMetadata("en", page);
      const [image] = metadata.openGraph?.images as Array<Record<string, unknown>>;
      assert.deepEqual({ ...image, alt: undefined }, { url: "/og-dr-ahmed-soliman.jpg", width: 1200, height: 630, type: "image/jpeg", alt: undefined });
      assert.deepEqual(metadata.twitter?.images, ["/og-dr-ahmed-soliman.jpg"]);
    }
  });

  it("fails clearly for an image that was not prepared", async () => {
    fake.tables.heroes = PAGE_KEYS.map((page) => ({ page_key: page, image_id: IDS.unprepared }));
    await assert.rejects(getHero("home"), (error: Error) => error instanceof StrictCmsError && /new-upload\.jpg was not prepared for the static export/.test(error.message));
  });

  it("fails clearly when an SVG is chosen as a social-card image", async () => {
    fake.tables.seo_pages = PAGE_KEYS.map((page) => ({ page_key: page, og_image_id: IDS.svg }));
    await assert.rejects(getSeo("about"), /logo\.svg cannot be used as a social-card \(Open Graph\) image/);
  });

  it("fails when the images were not prepared at all", async () => {
    delete process.env.STATIC_MEDIA_MANIFEST;
    await assert.rejects(getHero("home"), /STATIC_MEDIA_MANIFEST is not set[\s\S]*npm run build:static/);
  });

  it("returns the Supabase URLs while the build lists the images to prepare", async () => {
    process.env.STATIC_MEDIA_COLLECT = "1";
    assert.equal((await getHero("home")).image, storage("hero.jpg"));
    assert.equal((await getSiteData()).settings.favicon, storage("favicon.png"));
  });

  it("gives structured data an absolute image URL", async () => {
    const schema = physicianSchema("ar", await getSiteData(), HERO);
    assert.equal(schema.image, `https://aspaincare.com${HERO}`);
    assert.equal(schema.url, "https://aspaincare.com/ar/");
  });
});

describe("normal builds (Vercel) are unchanged", () => {
  beforeEach(() => {
    delete process.env.STATIC_EXPORT;
    process.env.STATIC_MEDIA_MANIFEST = manifestFile; // ignored outside the static export
    resetFake(cms());
  });
  afterEach(() => {
    delete process.env.STATIC_MEDIA_MANIFEST;
  });

  it("keeps the Supabase URLs and absolute image URLs; the OG fallback is the same /og-dr-ahmed-soliman.jpg", async () => {
    assert.equal((await getHero("home")).image, storage("hero.jpg"));
    const { settings } = await getSiteData();
    assert.equal(settings.favicon, storage("favicon.png"));
    assert.equal(settings.defaultOgImage, storage("hero.jpg"));
    const about = await pageMetadata("ar", "about");
    assert.equal((about.openGraph?.images as Array<{ url: string }>)[0].url, storage("hero.jpg"));
    assert.equal(about.alternates?.canonical, "/ar/about");
    fake.tables.site_settings[0].default_og_image_id = null;
    assert.deepEqual((await pageMetadata("en", "home")).twitter?.images, ["/og-dr-ahmed-soliman.jpg"]);
    assert.equal(physicianSchema("ar", await getSiteData(), storage("hero.jpg")).image, storage("hero.jpg"));
  });
});
