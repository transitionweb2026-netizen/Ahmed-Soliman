/* Image preparation for the static export (scripts/static/prepare-images.mts), with generated images. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import sharp from "sharp";
import { addHighQualityFiles, download, prepareImages, processImage } from "../scripts/static/prepare-images.mts";
import type { CollectedImage } from "../scripts/static/collect-images.mts";

const URL_BASE = "https://fake-project.supabase.invalid/storage/v1/object/public/images";
const image = (file: string, roles: CollectedImage["roles"] = [], mime: string | null = null): CollectedImage => ({ url: `${URL_BASE}/${file}`, mime, roles });
const cache = () => mkdtempSync(path.join(os.tmpdir(), "static-images-"));
const photo = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#48a4a4" } });
const size = async (file: string) => {
  const meta = await sharp(file).metadata();
  return [meta.format, meta.width, meta.height];
};

describe("prepared image files", () => {
  it("writes WebP at every srcset width up to the source width, and never upscales", async () => {
    const dir = cache();
    const result = await processImage(image("Photo Wide.jpg"), await photo(1000, 500).jpeg().toBuffer(), dir);
    assert.match(result.entry.src, /^\/media\/photo-wide-[0-9a-f]{12}\.1000w\.webp$/);
    assert.equal(result.entry.kind, "responsive");
    assert.deepEqual([result.entry.width, result.entry.height], [1000, 500]);
    const widths = [...result.files.keys()].map((p) => Number(/\.(\d+)w\.webp$/.exec(p)![1]));
    assert.deepEqual(widths, [32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1000]);
    assert.deepEqual(await size(result.files.get(result.entry.src)!), ["webp", 1000, 500]);
    assert.deepEqual(await size(result.files.get(result.entry.src.replace("1000w", "640w"))!), ["webp", 640, 320]);
  });

  it("scales very large sources down to 3840px", async () => {
    const result = await processImage(image("huge.png"), await photo(5000, 1000).png().toBuffer(), cache());
    assert.match(result.entry.src, /\.3840w\.webp$/);
    assert.deepEqual([result.entry.width, result.entry.height], [3840, 768]);
  });

  it("applies the EXIF rotation of phone photos", async () => {
    const rotated = await photo(600, 400).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const result = await processImage(image("phone.jpg"), rotated, cache());
    assert.deepEqual([result.entry.width, result.entry.height], [400, 600]);
    assert.deepEqual(await size(result.files.get(result.entry.src)!), ["webp", 400, 600]);
  });

  it("keeps SVG and animated images byte-for-byte", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>');
    const svgResult = await processImage(image("icon.svg", [], "image/svg+xml"), svg, cache());
    assert.equal(svgResult.entry.kind, "original");
    assert.match(svgResult.entry.src, /^\/media\/icon-[0-9a-f]{12}\.svg$/);
    assert.deepEqual(readFileSync(svgResult.files.get(svgResult.entry.src)!), svg);

    const frame = (background: string) => sharp({ create: { width: 40, height: 30, channels: 3, background } }).png().toBuffer();
    const gif = await sharp([await frame("#ff0000"), await frame("#00ff00")], { join: { animated: true } }).gif().toBuffer();
    const gifResult = await processImage(image("anim.gif"), gif, cache());
    assert.equal(gifResult.entry.kind, "original");
    assert.match(gifResult.entry.src, /\.gif$/);
    assert.deepEqual(readFileSync(gifResult.files.get(gifResult.entry.src)!), gif);
    assert.equal((await sharp(gifResult.files.get(gifResult.entry.src)!, { animated: true }).metadata()).pages, 2);
  });

  it("adds a JPEG social card (at most 1200px) and the original favicon when asked", async () => {
    const png = await sharp({ create: { width: 1600, height: 900, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const result = await processImage(image("card.png", ["og", "original"]), png, cache());
    assert.match(result.entry.og!, /\.og\.jpg$/);
    assert.deepEqual(await size(result.files.get(result.entry.og!)!), ["jpeg", 1200, 675]);
    assert.match(result.entry.original!, /\.png$/);
    assert.deepEqual(readFileSync(result.files.get(result.entry.original!)!), png);

    const svgOg = await processImage(image("logo.svg", ["og"], "image/svg+xml"), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), cache());
    assert.equal(svgOg.entry.og, undefined, "an SVG is not turned into a social card");
  });

  it("names files by content: the same image gets the same names, a changed one new names", async () => {
    const a = await photo(300, 200).jpeg().toBuffer();
    const b = await photo(300, 201).jpeg().toBuffer();
    const first = await processImage(image("same.jpg"), a, cache());
    const again = await processImage(image("same.jpg"), a, cache());
    const changed = await processImage(image("same.jpg"), b, cache());
    assert.equal(first.entry.src, again.entry.src);
    assert.notEqual(first.entry.src, changed.entry.src);
  });

  it("adds quality-85 files at the same widths", async () => {
    const dir = cache();
    const result = await processImage(image("hero.jpg"), await photo(700, 400).jpeg().toBuffer(), dir);
    const high = await addHighQualityFiles([result.entry], dir);
    const widths = [...high.keys()].map((p) => Number(/\.(\d+)w\.q85\.webp$/.exec(p)![1]));
    assert.deepEqual(widths, [32, 48, 64, 96, 128, 256, 384, 640, 700]);
    assert.deepEqual(await size(high.get(result.entry.src.replace(".webp", ".q85.webp"))!), ["webp", 700, 400]);
  });

  it("fails clearly for files that are not images", async () => {
    await assert.rejects(processImage(image("notes.jpg"), Buffer.from("not an image"), cache()), /notes\.jpg could not be read as an image/);
  });
});

describe("downloading", () => {
  const response = (status: number, body = "") => new Response(body, { status });

  it("stops at once on a missing file, with the URL in the message", async () => {
    let calls = 0;
    const fetch404 = (async () => (calls++, response(404))) as unknown as typeof fetch;
    await assert.rejects(download(`${URL_BASE}/gone.jpg`, fetch404, 1), /Could not download the CMS image .*gone\.jpg: HTTP 404/);
    assert.equal(calls, 1);
  });

  it("retries server and network errors, then succeeds", async () => {
    let calls = 0;
    const flaky = (async () => {
      calls++;
      if (calls === 1) throw new TypeError("fetch failed");
      if (calls === 2) return response(503);
      return response(200, "bytes");
    }) as unknown as typeof fetch;
    assert.equal((await download(`${URL_BASE}/a.jpg`, flaky, 1)).toString(), "bytes");
    assert.equal(calls, 3);
  });

  it("fails the whole preparation when one image cannot be downloaded", async () => {
    const failing = (async () => response(500)) as unknown as typeof fetch;
    await assert.rejects(prepareImages({ images: [image("a.jpg")], cacheDir: cache(), fetchImpl: failing, retryDelayMs: 1 }), /a\.jpg: HTTP 500/);
  });
});
