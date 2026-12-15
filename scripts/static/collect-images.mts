/*
 * Lists the CMS images the public pages use, by calling the same data getters
 * the pages call (lib/cms/data.ts) and keeping every Supabase Storage URL they
 * return. Runs in strict mode (STATIC_EXPORT=1), so a missing or misconfigured
 * CMS fails here already, and with STATIC_MEDIA_COLLECT=1, so URLs are not yet
 * replaced by local files.
 *
 * Needs the react-server condition (lib/cms/data.ts imports "server-only").
 */
import { pageKeys } from "../../lib/cms/types";
import { isImageMedia } from "../../lib/static-export/media-names";

export type ImageRole = "og" | "original";
export type CollectedImage = { url: string; mime: string | null; roles: ImageRole[] };

type DataModule = typeof import("../../lib/cms/data");

/**
 * How each export of lib/cms/data.ts is called. Every export must be listed:
 * tests/static-export-collect.test.ts fails when a new getter is added here
 * without deciding how it is collected.
 */
export const GETTER_CALLS = {
  isCmsLive: "once",
  getMedia: "skip: the whole media library, used pages or not (read below for MIME types only)",
  getSiteData: "once",
  getHero: "per-page",
  getSeo: "per-page",
  getAllSections: "once",
  getSection: "skip: one key of getAllSections",
  getStats: "once",
  getServices: "once",
  getTreatments: "once",
  getTechnologies: "once",
  getSpecialties: "once",
  getTimeline: "once",
  getAchievements: "once",
  getJourney: "once",
  getReasons: "once",
  getVideos: "once",
  getFeaturedVideos: "skip: a subset of getVideos",
  getArticles: "once",
  getArticle: "skip: one article of getArticles, looked up by slug",
  getReviews: "once",
  getFaqs: "once",
} as const satisfies Record<keyof DataModule, string>;

/** Every string inside a value (objects, arrays, Maps). */
function* strings(value: unknown, seen = new Set<unknown>()): Generator<string> {
  if (typeof value === "string") {
    yield value;
    return;
  }
  if (!value || typeof value !== "object" || seen.has(value)) return;
  seen.add(value);
  const children = value instanceof Map ? value.values() : Array.isArray(value) ? value : Object.values(value);
  for (const child of children) yield* strings(child, seen);
}

export async function collectPublicImages(supabaseUrl: string): Promise<CollectedImage[]> {
  if (process.env.STATIC_EXPORT !== "1" || process.env.STATIC_MEDIA_COLLECT !== "1") {
    throw new Error("collectPublicImages() runs only with STATIC_EXPORT=1 and STATIC_MEDIA_COLLECT=1.");
  }
  const data: DataModule = await import("../../lib/cms/data");
  await data.isCmsLive(); // strict checks first: Supabase reachable, site_settings present, production address

  const results: unknown[] = [];
  for (const [name, how] of Object.entries(GETTER_CALLS) as Array<[keyof DataModule, string]>) {
    const getter = data[name] as (...args: unknown[]) => Promise<unknown>;
    if (how === "once") results.push(await getter());
    else if (how === "per-page") for (const page of pageKeys) results.push(await getter(page));
  }

  const media = await data.getMedia();
  const mimeByUrl = new Map([...media.values()].map((m) => [m.public_url, m.mime_type]));
  const storagePrefix = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/`;

  const images = new Map<string, CollectedImage>();
  for (const value of strings(results)) {
    if (!value.startsWith(storagePrefix)) continue;
    const mime = mimeByUrl.get(value) ?? null;
    if (isImageMedia(value, mime) && !images.has(value)) images.set(value, { url: value, mime, roles: [] });
  }

  // Social cards: the default OG image and each page's OG image (without them, public/og-dr-ahmed-soliman.jpg is used).
  // Favicon: kept in its original format.
  const site = await data.getSiteData();
  const addRole = (url: string | undefined, role: ImageRole) => {
    const image = url ? images.get(url) : undefined;
    if (image && !image.roles.includes(role)) image.roles.push(role);
  };
  addRole(site.settings.defaultOgImage, "og");
  addRole(site.settings.favicon, "original");
  for (const page of pageKeys) addRole((await data.getSeo(page)).ogImage, "og");

  return [...images.values()].sort((a, b) => a.url.localeCompare(b.url));
}
