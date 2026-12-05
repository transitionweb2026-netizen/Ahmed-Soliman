/*
 * Downloads the CMS images the public pages use and writes the optimized
 * files of the static export (names: lib/static-export/media-names.ts).
 *
 * - Photos (JPEG, PNG, static WebP/GIF, AVIF, TIFF, HEIF): auto-rotated, then
 *   WebP at every srcset width up to the source width (never upscaled; at most
 *   3840px), quality 75. Quality-85 files are added after the build for the
 *   images that ask for them (addHighQualityFiles).
 * - SVG, ICO and animated GIF/WebP: kept byte-for-byte (not converted).
 * - Social-card images: a JPEG at most 1200px wide. Favicon: original bytes.
 *
 * Only public URLs are read (plain GET, no Supabase image transformations);
 * nothing in Supabase is changed. Encoded files are cached by content hash in
 * the build cache, so an unchanged image is not encoded again. Any download or
 * processing failure stops the build with the image URL in the message.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  HIGH_QUALITY,
  MAX_WIDTH,
  OG_QUALITY,
  OG_WIDTH,
  STANDARD_QUALITY,
  type ManifestEntry,
  type MediaManifest,
  ogPath,
  originalPath,
  responsivePath,
  slugForFile,
  variantWidths,
} from "../../lib/static-export/media-names";
import type { CollectedImage } from "./collect-images.mts";

/** Bump when the encoding settings change: every file then gets a new name (safe with long-lived caching). */
export const PROCESSING_VERSION = "aspaincare-media-v1";
const MAX_DOWNLOAD_BYTES = 60 * 1024 * 1024;
/** Behind the transparent parts of an image turned into a JPEG social card: the site background. */
const OG_BACKGROUND = "#041414";

export type ImageStats = { url: string; key: string; kind: ManifestEntry["kind"]; sourceBytes: number; files: number; largestFileBytes: number; totalBytes: number };

export type PrepareResult = {
  manifest: MediaManifest;
  /** Public path (/media/…) → file in the build cache. */
  files: Map<string, string>;
  stats: ImageStats[];
};

type Options = {
  images: CollectedImage[];
  cacheDir: string;
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
  retryDelayMs?: number;
};

export async function prepareImages({ images, cacheDir, fetchImpl = fetch, log = () => {}, retryDelayMs = 1000 }: Options): Promise<PrepareResult> {
  mkdirSync(path.join(cacheDir, "media"), { recursive: true });
  mkdirSync(path.join(cacheDir, "sources"), { recursive: true });
  const manifest: MediaManifest = { version: 1, images: {} };
  const files = new Map<string, string>();
  const stats: ImageStats[] = [];

  // A few images at a time; sharp already uses several threads per image.
  const queue = [...images];
  const worker = async () => {
    for (let image = queue.shift(); image; image = queue.shift()) {
      const bytes = await download(image.url, fetchImpl, retryDelayMs);
      const result = await processImage(image, bytes, cacheDir);
      manifest.images[image.url] = result.entry;
      for (const [publicPath, file] of result.files) files.set(publicPath, file);
      stats.push(result.stats);
      log(`  ${result.stats.kind === "responsive" ? "optimized" : "kept as is"}  ${image.url.split("/").pop()} → ${result.entry.src}`);
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  // Deterministic order regardless of download timing.
  manifest.images = Object.fromEntries(Object.entries(manifest.images).sort(([a], [b]) => a.localeCompare(b)));
  stats.sort((a, b) => a.url.localeCompare(b.url));
  return { manifest, files: new Map([...files].sort(([a], [b]) => a.localeCompare(b))), stats };
}

export async function download(url: string, fetchImpl: typeof fetch, retryDelayMs = 1000): Promise<Buffer> {
  let lastError = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
        if (response.status >= 400 && response.status < 500 && response.status !== 429) break; // missing or forbidden: retrying won't help
      } else {
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length === 0) lastError = "the file is empty";
        else if (bytes.length > MAX_DOWNLOAD_BYTES) throw new Error(`the file is larger than ${MAX_DOWNLOAD_BYTES / 1024 / 1024} MB`);
        else return bytes;
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (/larger than/.test(lastError)) break;
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
  }
  throw new Error(`[static-export] Could not download the CMS image ${url}: ${lastError}. The static build stops instead of publishing a page with a missing image.`);
}

/** "<svg", "<?xml … <svg" → svg; the ICO header → ico; otherwise null (sharp decides). */
function sniff(bytes: Buffer): "svg" | "ico" | null {
  if (bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return "ico";
  const head = bytes.subarray(0, 2048).toString("utf8").replace(/^﻿/, "").trimStart();
  if (/^<svg[\s>]/i.test(head) || (/^<(\?xml|!--|!doctype svg)/i.test(head) && /<svg[\s>]/i.test(head))) return "svg";
  return null;
}

const EXTENSION: Record<string, string> = { jpeg: "jpg", png: "png", webp: "webp", gif: "gif", avif: "avif", tiff: "tiff", heif: "heic", svg: "svg", ico: "ico" };
const RASTER = new Set(["jpeg", "png", "webp", "gif", "avif", "tiff", "heif"]);

type Processed = { entry: ManifestEntry; files: Map<string, string>; stats: ImageStats };

export async function processImage(image: CollectedImage, bytes: Buffer, cacheDir: string): Promise<Processed> {
  const fail = (reason: string): never => {
    throw new Error(`[static-export] The CMS image ${image.url} ${reason}. Replace it in the CMS with a JPEG, PNG or WebP, then rebuild.`);
  };
  const hash = createHash("sha256").update(`${PROCESSING_VERSION}\0`).update(bytes).digest("hex").slice(0, 12);
  const name = decodeURIComponent(new URL(image.url).pathname.split("/").pop() ?? "");
  const key = `${slugForFile(name)}-${hash}`;
  const files = new Map<string, string>();

  let format: string | undefined = sniff(bytes) ?? undefined;
  let width = 0;
  let height = 0;
  let animated = false;
  let orientation = 1;
  if (format !== "ico") {
    try {
      const meta = await sharp(bytes, { failOn: "error" }).metadata();
      format = format ?? meta.format;
      width = meta.width ?? 0;
      height = meta.height ?? 0;
      animated = (meta.pages ?? 1) > 1;
      orientation = meta.orientation ?? 1;
    } catch (error) {
      if (format !== "svg") fail(`could not be read as an image (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  if (!format || !(format in EXTENSION)) fail(`is not a supported image format (${format ?? "unknown"})`);
  if (orientation >= 5) [width, height] = [height, width]; // EXIF rotation by 90°

  const sourceFile = path.join(cacheDir, "sources", `${key}.${EXTENSION[format!]}`);
  if (!existsSync(sourceFile)) writeAtomic(sourceFile, bytes);

  const encode = async (publicPath: string, make: () => Promise<Buffer>) => {
    const file = path.join(cacheDir, "media", path.posix.basename(publicPath));
    if (!existsSync(file) || statSync(file).size === 0) {
      try {
        writeAtomic(file, await make());
      } catch (error) {
        fail(`could not be converted (${error instanceof Error ? error.message : String(error)})`);
      }
    }
    files.set(publicPath, file);
    return publicPath;
  };
  const copyOriginal = () => encode(originalPath(key, EXTENSION[format!]), async () => bytes);
  const input = () => sharp(bytes, { failOn: "error" }).rotate();

  let entry: ManifestEntry;
  if (RASTER.has(format!) && !animated) {
    const maxWidth = Math.min(width, MAX_WIDTH);
    if (!maxWidth) fail("has no readable size");
    for (const w of variantWidths(maxWidth)) {
      await encode(responsivePath(key, w), () => input().resize({ width: w, withoutEnlargement: true }).webp({ quality: STANDARD_QUALITY }).toBuffer());
    }
    entry = {
      src: responsivePath(key, maxWidth),
      kind: "responsive",
      width: maxWidth,
      height: Math.round((height * maxWidth) / width),
      source: sourceFile,
      sourceBytes: bytes.length,
    };
  } else {
    // SVG, ICO, animated GIF/WebP: served exactly as uploaded.
    entry = { src: await copyOriginal(), kind: "original", width, height, source: sourceFile, sourceBytes: bytes.length };
  }

  if (image.roles.includes("og") && format !== "svg" && format !== "ico") {
    entry.og = await encode(ogPath(key), () =>
      input().resize({ width: OG_WIDTH, withoutEnlargement: true }).flatten({ background: OG_BACKGROUND }).jpeg({ quality: OG_QUALITY, mozjpeg: true }).toBuffer(),
    );
  }
  if (image.roles.includes("original")) entry.original = entry.kind === "original" ? entry.src : await copyOriginal();

  const sizes = [...files.values()].map((file) => statSync(file).size);
  const largest = statSync(files.get(entry.src)!).size;
  return {
    entry,
    files,
    stats: { url: image.url, key, kind: entry.kind, sourceBytes: bytes.length, files: files.size, largestFileBytes: largest, totalBytes: sizes.reduce((a, b) => a + b, 0) },
  };
}

/**
 * Quality-85 files (quality={85}: hero, doctor portrait, video posters) for
 * the given images, at every width. Returns public path → cache file.
 */
export async function addHighQualityFiles(entries: ManifestEntry[], cacheDir: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const entry of entries) {
    if (entry.kind !== "responsive") continue;
    const key = path.posix.basename(entry.src).replace(/\.\d+w\.webp$/, "");
    const bytes = readFileSync(entry.source);
    for (const w of variantWidths(entry.width)) {
      const publicPath = responsivePath(key, w, true);
      const file = path.join(cacheDir, "media", path.posix.basename(publicPath));
      if (!existsSync(file) || statSync(file).size === 0) {
        writeAtomic(file, await sharp(bytes, { failOn: "error" }).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: HIGH_QUALITY }).toBuffer());
      }
      files.set(publicPath, file);
    }
  }
  return files;
}

function writeAtomic(file: string, bytes: Buffer) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, bytes);
  renameSync(temp, file);
}
