import "server-only";
import { readFileSync } from "node:fs";
import { isStrictCms, StrictCmsError } from "@/lib/cms/strict";
import { isImageMedia, type MediaManifest } from "./media-names";

/*
 * Static export: CMS image URLs → the optimized local files.
 *
 * `npm run build:static` prepares the images first and passes the manifest
 * path in STATIC_MEDIA_MANIFEST. Outside the static export (Vercel, local
 * dev) every function here returns the Supabase URL unchanged.
 */

export type MediaVariant = "src" | "og" | "original";

let loaded: { path: string; manifest: MediaManifest } | null = null;

/** Tests only: forget the manifest read earlier. */
export function resetMediaManifestCache(): void {
  loaded = null;
}

function manifest() {
  const path = process.env.STATIC_MEDIA_MANIFEST;
  if (!path) {
    throw new StrictCmsError(
      "STATIC_MEDIA_MANIFEST is not set, so the CMS images were not prepared. Build the static site with `npm run build:static`.",
    );
  }
  if (loaded?.path !== path) {
    let parsed: MediaManifest;
    try {
      parsed = JSON.parse(readFileSync(path, "utf8")) as MediaManifest;
    } catch (error) {
      throw new StrictCmsError(`Could not read the image manifest ${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (parsed?.version !== 1 || typeof parsed.images !== "object") throw new StrictCmsError(`The image manifest ${path} is not valid.`);
    loaded = { path, manifest: parsed };
  }
  return loaded;
}

/** While `npm run build:static` lists the images it has to prepare, URLs stay as they are. */
const collecting = () => process.env.STATIC_MEDIA_COLLECT === "1";

/**
 * The URL a public page uses for a CMS media file. In the static export an
 * image becomes its local file (or one of its variants); a missing image fails
 * the build. Videos and other files keep their Supabase URL.
 */
export function publicMediaUrl(url: string, mime: string | null | undefined, variant: MediaVariant = "src"): string {
  if (!isStrictCms() || collecting() || !isImageMedia(url, mime)) return url;
  const entry = manifest().manifest.images[url];
  if (!entry) {
    throw new StrictCmsError(`The CMS image ${url} was not prepared for the static export. Run \`npm run build:static\` again.`);
  }
  const file = variant === "src" ? entry.src : entry[variant];
  if (!file) {
    const what = variant === "og" ? "a social-card (Open Graph) image" : "the favicon";
    throw new StrictCmsError(`The CMS image ${url} cannot be used as ${what} (it is ${entry.kind === "original" ? "an SVG or animated image" : "not prepared for it"}). Choose a JPEG or PNG in the CMS, then rebuild.`);
  }
  return file;
}
