/* Static export: image file names, the next/image loader, and trailing-slash page links. */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import staticImageLoader from "../lib/static-export/image-loader";
import {
  ALL_WIDTHS,
  isImageMedia,
  loaderPath,
  ogPathFor,
  parseResponsivePath,
  responsivePath,
  slugForFile,
  variantWidths,
} from "../lib/static-export/media-names";
import { localePath, resolveHref, sitePath, withoutTrailingSlash, withTrailingSlash } from "../lib/i18n";

const SRC = "/media/hero-0123456789ab.2400w.webp";

describe("image file names", () => {
  it("round-trips responsive names", () => {
    assert.equal(responsivePath("hero-0123456789ab", 640), "/media/hero-0123456789ab.640w.webp");
    assert.equal(responsivePath("hero-0123456789ab", 640, true), "/media/hero-0123456789ab.640w.q85.webp");
    assert.deepEqual(parseResponsivePath("/media/hero-0123456789ab.640w.q85.webp"), { key: "hero-0123456789ab", width: 640, high: true });
    assert.equal(parseResponsivePath("/media/icon-0123456789ab.svg"), null);
    assert.equal(parseResponsivePath("/images/transition-logo.png"), null);
    assert.equal(ogPathFor(SRC), "/media/hero-0123456789ab.og.jpg");
    assert.equal(ogPathFor("/media/icon-0123456789ab.svg"), null);
  });

  it("never produces a width above the source (no upscaling)", () => {
    assert.deepEqual(variantWidths(300), [32, 48, 64, 96, 128, 256, 300]);
    assert.deepEqual(variantWidths(3840), ALL_WIDTHS);
    assert.deepEqual(variantWidths(20), [20]);
  });

  it("makes readable, safe file names", () => {
    assert.equal(slugForFile("Hero Photo (1).JPG"), "hero-photo-1");
    assert.equal(slugForFile("صورة.png"), "image");
    assert.equal(slugForFile(`${"a".repeat(60)}.jpg`).length, 40);
  });

  it("tells images from videos by MIME type, or by extension when it is missing", () => {
    assert.equal(isImageMedia("https://x/a.bin", "image/png"), true);
    assert.equal(isImageMedia("https://x/a.jpg", "video/mp4"), false);
    assert.equal(isImageMedia("https://x/a.webp", null), true);
    assert.equal(isImageMedia("https://x/a.mp4", null), false);
  });
});

describe("next/image loader (static export)", () => {
  it("maps each srcset width to its prepared file", () => {
    assert.equal(staticImageLoader({ src: SRC, width: 640 }), "/media/hero-0123456789ab.640w.webp");
    assert.equal(staticImageLoader({ src: SRC, width: 640, quality: 75 }), "/media/hero-0123456789ab.640w.webp");
    assert.equal(staticImageLoader({ src: SRC, width: 640, quality: 85 }), "/media/hero-0123456789ab.640w.q85.webp");
  });

  it("serves the largest file for widths above the source", () => {
    assert.equal(staticImageLoader({ src: SRC, width: 3840 }), SRC);
    assert.equal(staticImageLoader({ src: SRC, width: 3840, quality: 85 }), "/media/hero-0123456789ab.2400w.q85.webp");
  });

  it("rounds an unusual width up to a prepared one", () => {
    assert.equal(loaderPath(SRC, 500), "/media/hero-0123456789ab.640w.webp");
  });

  it("serves SVG, animated and site files unchanged", () => {
    for (const src of ["/media/icon-0123456789ab.svg", "/media/anim-0123456789ab.gif", "/images/transition-logo.png"]) {
      assert.equal(staticImageLoader({ src, width: 64 }), src);
    }
  });

  it("fails for images that were not prepared (remote URLs)", () => {
    for (const src of ["https://project.supabase.co/storage/v1/object/public/images/a.jpg", "https://images.unsplash.com/x", "//evil.example/a.jpg"]) {
      assert.throws(() => staticImageLoader({ src, width: 640 }), /was not prepared for the static export/);
    }
  });
});

describe("page links", () => {
  afterEach(() => {
    delete process.env.STATIC_EXPORT;
  });

  it("adds the final slash before a query or hash", () => {
    assert.equal(withTrailingSlash("/ar/about"), "/ar/about/");
    assert.equal(withTrailingSlash("/ar/"), "/ar/");
    assert.equal(withTrailingSlash("/ar/services#treatments"), "/ar/services/#treatments");
    assert.equal(withTrailingSlash("/ar/x?y=1#z"), "/ar/x/?y=1#z");
    assert.equal(withoutTrailingSlash("/ar/about/"), "/ar/about");
    assert.equal(withoutTrailingSlash("/"), "/");
  });

  it("are unchanged in normal builds", () => {
    delete process.env.STATIC_EXPORT;
    assert.equal(localePath("ar"), "/ar");
    assert.equal(localePath("en", "/about"), "/en/about");
    assert.equal(resolveHref("ar", "/services#treatments"), "/ar/services#treatments");
    assert.equal(sitePath("/en/videos"), "/en/videos");
  });

  it("end with a slash in the static export (pages are folders)", () => {
    process.env.STATIC_EXPORT = "1";
    assert.equal(localePath("ar"), "/ar/");
    assert.equal(localePath("en", "/about"), "/en/about/");
    assert.equal(resolveHref("ar", "/"), "/ar/");
    assert.equal(resolveHref("ar", "/services#treatments"), "/ar/services/#treatments");
    assert.equal(resolveHref("ar", "https://wa.me/1"), "https://wa.me/1");
    assert.equal(resolveHref("ar", "tel:+201"), "tel:+201");
  });
});
