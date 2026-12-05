/*
 * Static export (Hostinger): names of the optimized CMS image files.
 *
 * The build downloads every CMS image the public pages use, converts it to
 * WebP at the widths Next.js asks for, and serves the files from /media/.
 * The image loader (browser + build), the preparation step and the export
 * validator all use these names, so they always agree. Pure: no Node APIs.
 *
 *   /media/<key>.<width>w.webp       responsive WebP, quality 75
 *   /media/<key>.<width>w.q85.webp   the same for quality={85} images
 *   /media/<key>.og.jpg              social-card (Open Graph) JPEG
 *   /media/<key>.<ext>               original bytes (SVG, animated, favicon)
 *
 * <key> is "<name>-<content hash>", so a changed image always gets new file
 * names and the files can be cached forever.
 */

/** Next.js default image widths; next.config.ts repeats them for the export build (kept in step by a test). */
export const IMAGE_SIZES = [32, 48, 64, 96, 128, 256, 384] as const;
export const DEVICE_SIZES = [640, 750, 828, 1080, 1200, 1920, 2048, 3840] as const;
export const ALL_WIDTHS: readonly number[] = [...IMAGE_SIZES, ...DEVICE_SIZES];
/** The widest file ever produced (the largest srcset width). Larger sources are scaled down to it. */
export const MAX_WIDTH = 3840;

/** WebP quality of the standard files, and of the files for components that ask for quality={85}. */
export const STANDARD_QUALITY = 75;
export const HIGH_QUALITY = 85;
/** Open Graph card: JPEG (every social network reads it), at most 1200px wide. */
export const OG_WIDTH = 1200;
export const OG_QUALITY = 82;

export const MEDIA_DIR = "/media";

const KEY_PATTERN = "[a-z0-9]+(?:-[a-z0-9]+)*";
const RESPONSIVE = new RegExp(`^/media/(${KEY_PATTERN})\\.(\\d+)w(\\.q85)?\\.webp$`);

export type ResponsiveRef = { key: string; width: number; high: boolean };

/** True for quality={85} (anything from 80 up); the rest use the standard quality. */
export function isHighQuality(quality: number | undefined): boolean {
  return (quality ?? STANDARD_QUALITY) >= 80;
}

export function responsivePath(key: string, width: number, high = false): string {
  return `${MEDIA_DIR}/${key}.${width}w${high ? ".q85" : ""}.webp`;
}

export function parseResponsivePath(path: string): ResponsiveRef | null {
  const match = RESPONSIVE.exec(path);
  return match ? { key: match[1], width: Number(match[2]), high: Boolean(match[3]) } : null;
}

export function ogPath(key: string): string {
  return `${MEDIA_DIR}/${key}.og.jpg`;
}

export function originalPath(key: string, extension: string): string {
  return `${MEDIA_DIR}/${key}.${extension}`;
}

/**
 * The widths produced for an image whose largest file is `maxWidth` wide:
 * every srcset width below it, plus `maxWidth` itself. Never wider than the
 * source, so nothing is upscaled.
 */
export function variantWidths(maxWidth: number): number[] {
  return [...ALL_WIDTHS.filter((width) => width < maxWidth), maxWidth];
}

/**
 * The file for one srcset entry. `src` is the image's largest file
 * (/media/<key>.<max>w.webp); a requested width above it gets that file.
 * Other local files (SVG, animated images, /images/…) are served as they are.
 * Anything else was not prepared for the static export, so it fails.
 */
export function loaderPath(src: string, width: number, quality?: number): string {
  const ref = parseResponsivePath(src);
  if (ref && !ref.high) {
    const chosen = width >= ref.width ? ref.width : (ALL_WIDTHS.find((w) => w >= width && w < ref.width) ?? ref.width);
    return responsivePath(ref.key, chosen, isHighQuality(quality));
  }
  if (src.startsWith("/") && !src.startsWith("//")) return src;
  throw new Error(
    `[static-export] The image ${JSON.stringify(src)} was not prepared for the static export. ` +
      "CMS images are downloaded and optimized by `npm run build:static`; other images must be files in public/.",
  );
}

/** The Open Graph JPEG of a responsive image (/media/<key>.<w>w.webp → /media/<key>.og.jpg), or null. */
export function ogPathFor(src: string): string | null {
  const ref = parseResponsivePath(src);
  return ref ? ogPath(ref.key) : null;
}

/** "Hero Photo (1).JPG" → "hero-photo-1"; empty → "image". At most 40 characters. */
export function slugForFile(name: string): string {
  const base = name.replace(/\.[a-z0-9]+$/i, "");
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return slug || "image";
}

/** What the data layer serves for one CMS image in the static export. */
export type ManifestEntry = {
  /** The file components render: the largest responsive WebP, or the original (SVG, animated, icon). */
  src: string;
  kind: "responsive" | "original";
  width: number;
  height: number;
  /** Open Graph JPEG, when the image is used (or may be used) as a social card. */
  og?: string;
  /** The original bytes, when the image is the favicon. */
  original?: string;
  /** Downloaded source in the build cache (used to add quality-85 files after the build). */
  source: string;
  sourceBytes: number;
};

export type MediaManifest = {
  version: 1;
  /** Keyed by the Supabase public URL of the source image. */
  images: Record<string, ManifestEntry>;
};

const IMAGE_EXTENSIONS = /\.(avif|bmp|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i;

/** CMS media that is an image (by MIME type, or by file extension when the type is missing). */
export function isImageMedia(url: string, mime: string | null | undefined): boolean {
  if (mime) return mime.toLowerCase().startsWith("image/");
  return IMAGE_EXTENSIONS.test(new URL(url, "https://x.invalid").pathname);
}
