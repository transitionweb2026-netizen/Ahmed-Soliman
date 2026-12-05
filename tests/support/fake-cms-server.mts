/*
 * A local stand-in for the Supabase project, for testing `npm run build:static`
 * end to end without any real project: an HTTP server on 127.0.0.1 with the
 * PostgREST tables the public site reads (filled from lib/cms/defaults.ts,
 * the site's own built-in content) and a public Storage bucket of generated
 * test images (photos, an EXIF-rotated photo, a small photo, a transparent
 * PNG, an SVG icon, an animated GIF).
 *
 *   node --conditions=react-server --import tsx tests/support/fake-cms-server.mts [port]
 *
 * The site reads it as https://fake-cms.invalid (a reserved name that can never
 * be a real host): tests/support/fake-cms-fetch.mjs, loaded into every build
 * process with NODE_OPTIONS, sends that address here. Strict mode keeps
 * requiring https, and no TLS check is turned off. Test data only.
 */
import { createServer } from "node:http";
import sharp from "sharp";
import { defaultContent, defaultHeroes, defaultSections, defaultSeo, defaultSite } from "../../lib/cms/defaults";
import { pageKeys } from "../../lib/cms/types";

type Row = Record<string, unknown>;
type Localized<T = string> = { ar: T; en: T };

const port = Number(process.argv[2] ?? 54443);
/** The address the site uses (see tests/support/fake-cms-fetch.mjs). */
export const FAKE_CMS_ORIGIN = "https://fake-cms.invalid";
const origin = FAKE_CMS_ORIGIN;

// ── Test images ───────────────────────────────────────────────────────────
const gradient = (width: number, height: number, from: string, to: string) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="${width * 0.3}" cy="${height * 0.4}" r="${Math.min(width, height) * 0.2}" fill="#fff" fill-opacity="0.35"/></svg>`,
  );
const files: Record<string, { bytes: Buffer; mime: string }> = {
  "photo-wide.jpg": { bytes: await sharp(gradient(2400, 1600, "#104848", "#48a4a4")).jpeg({ quality: 92 }).toBuffer(), mime: "image/jpeg" },
  // Stored landscape with EXIF orientation 6: shown as a 1200×1800 portrait.
  "photo-rotated.jpg": { bytes: await sharp(gradient(1800, 1200, "#203040", "#c9ecea")).jpeg({ quality: 90 }).withMetadata({ orientation: 6 }).toBuffer(), mime: "image/jpeg" },
  "photo-small.jpg": { bytes: await sharp(gradient(300, 200, "#402010", "#e0b080")).jpeg({ quality: 90 }).toBuffer(), mime: "image/jpeg" },
  "portrait.png": { bytes: await sharp(gradient(900, 1200, "#0b2b2b", "#8fd3d1")).ensureAlpha(0.8).png().toBuffer(), mime: "image/png" },
  "icon.svg": { bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="black"/></svg>'), mime: "image/svg+xml" },
  "favicon.png": { bytes: await sharp(gradient(64, 64, "#48a4a4", "#041414")).png().toBuffer(), mime: "image/png" },
  "animated.gif": {
    bytes: await sharp([await sharp(gradient(400, 300, "#ff0000", "#0000ff")).png().toBuffer(), await sharp(gradient(400, 300, "#00ff00", "#000000")).png().toBuffer()], {
      join: { animated: true },
    }).gif({ delay: [500, 500], loop: 0 }).toBuffer(),
    mime: "image/gif",
  },
};

const media: Row[] = Object.entries(files).map(([name, file], index) => ({
  id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  public_url: `${origin}/storage/v1/object/public/images/${name}`,
  alt_ar: "صورة",
  alt_en: "Photo",
  mime_type: file.mime,
  duration_seconds: null,
}));
const mediaId = (name: string) => media.find((m) => String(m.public_url).endsWith(`/${name}`))!.id;
const photos = ["photo-wide.jpg", "photo-rotated.jpg", "portrait.png", "photo-small.jpg"];
const photo = (i: number) => mediaId(photos[i % photos.length]);

// ── Tables, from the site's built-in content ──────────────────────────────
const L = (field: string, value: Localized | undefined): Row => ({ [`${field}_ar`]: value?.ar ?? "", [`${field}_en`]: value?.en ?? "" });
const LL = (field: string, value: Localized<string[]> | undefined): Row => ({ [`${field}_ar`]: value?.ar ?? [], [`${field}_en`]: value?.en ?? [] });
const uuid = (table: string, i: number) => `${table.length.toString(16).padStart(8, "0")}-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const { settings, contact } = defaultSite;

const tables: Record<string, Row[]> = {
  media,
  site_settings: [{
    id: 1, ...L("site_name", settings.name), ...L("tagline", settings.tagline), site_url: "https://aspaincare.com",
    ...L("seo_title", settings.seoTitle), ...L("seo_description", settings.seoDescription),
    default_og_image_id: mediaId("photo-wide.jpg"), favicon_id: mediaId("favicon.png"),
  }],
  contact_info: [{
    id: 1, phone: contact.phone, whatsapp_number: contact.whatsappNumber, ...L("whatsapp_message", contact.whatsappMessage),
    email: "test-only@fake-cms.invalid", ...L("address", contact.address), ...L("hours", contact.hours),
    booking_url: "", map_embed_url: "", latitude: contact.latitude, longitude: contact.longitude,
  }],
  social_links: defaultSite.socials.map((s, i) => ({ id: uuid("social", i), platform: s.platform, label: s.label, url: s.url, icon: s.icon, icon_media_id: i === 0 ? mediaId("icon.svg") : null, sort_order: i })),
  nav_items: defaultSite.nav.map((n, i) => ({ id: uuid("nav", i), nav_key: n.key, path: n.path, ...L("label", n.label), sort_order: i })),
  heroes: pageKeys.map((page, i) => {
    const h = defaultHeroes[page];
    return {
      page_key: page, image_id: photo(i), image_mobile_id: page === "home" ? mediaId("photo-rotated.jpg") : null,
      ...L("eyebrow", h.eyebrow), ...L("title", h.title), ...L("subtitle", h.subtitle),
      ...L("primary_label", h.primary.label), primary_href: h.primary.href, ...L("secondary_label", h.secondary.label), secondary_href: h.secondary.href,
      is_visible: h.visible, show_contact_panel: h.showContactPanel,
    };
  }),
  seo_pages: pageKeys.map((page) => {
    const s = defaultSeo[page];
    return { page_key: page, ...L("title", s.title), ...L("description", s.description), canonical_url: "", ...L("og_title", s.ogTitle), ...L("og_description", s.ogDescription), og_image_id: page === "contact" ? mediaId("portrait.png") : null };
  }),
  sections: Object.entries(defaultSections).map(([key, s], i) => ({
    section_key: key, ...L("eyebrow", s.eyebrow), ...L("title", s.title), ...L("subtitle", s.subtitle), ...L("body", s.body), ...L("caption", s.caption),
    ...LL("items", s.items), ...L("button_label", s.button.label), button_href: s.button.href, ...L("button2_label", s.button2.label), button2_href: s.button2.href,
    image_id: s.image ? photo(i) : null, video_id: null, poster_id: s.poster || s.video ? mediaId("photo-wide.jpg") : null,
  })),
  stats: defaultContent.stats.map((s, i) => ({ id: uuid("stats", i), value: s.value, prefix: s.prefix ?? "", suffix: s.suffix ?? "", ...L("label", s.label), icon: s.icon, sort_order: i })),
  services: defaultContent.services.map((s, i) => ({
    id: uuid("services", i), slug: s.slug, ...L("title", s.title), ...L("summary", s.summary), ...L("description", s.description), ...LL("benefits", s.benefits),
    image_id: photo(i), icon: s.icon, icon_media_id: i === 0 ? mediaId("icon.svg") : null, sort_order: i,
  })),
  service_images: [0, 1].map((i) => ({ id: uuid("gallery", i), service_id: uuid("services", 0), media_id: photo(i + 2), sort_order: i })),
  treatments: defaultContent.treatments.map((t, i) => ({
    id: uuid("treatments", i), slug: t.slug, ...L("title", t.title), ...L("summary", t.summary), ...L("description", t.description), ...LL("benefits", t.benefits), ...L("sessions", t.sessions),
    image_id: photo(i + 1), icon: t.icon, sort_order: i,
  })),
  technologies: defaultContent.technologies.map((d, i) => detail("technologies", d, i)),
  specialties: defaultContent.specialties.map((d, i) => detail("specialties", d, i)),
  timeline_items: defaultContent.timeline.map((m, i) => ({ id: uuid("timeline", i), period: m.period, ...L("title", m.role), ...L("subtitle", m.place), ...L("description", m.text), icon: m.icon, sort_order: i })),
  achievements: defaultContent.achievements.map((a, i) => ({ id: uuid("achievements", i), ...L("title", a.title), ...L("description", a.text), year: a.year ?? "", image_id: i === 0 ? mediaId("animated.gif") : photo(i), icon: a.icon, sort_order: i })),
  journey_steps: defaultContent.journey.map((j, i) => ({ id: uuid("journey", i), ...L("title", j.title), ...L("description", j.text), icon: j.icon, sort_order: i })),
  reasons: defaultContent.reasons.map((r, i) => ({ id: uuid("reasons", i), ...L("title", r.title), ...L("description", r.text), icon: r.icon, sort_order: i })),
  videos: defaultContent.videos.map((v, i) => ({
    id: uuid("videos", i), ...L("title", v.title), ...L("description", v.description), ...L("category", v.category), duration: v.duration,
    poster_id: photo(i), video_id: null, youtube_id: v.youtubeId ?? null, is_featured: i < 3, sort_order: i,
  })),
  articles: defaultContent.articles.map((a, i) => ({
    id: uuid("articles", i), slug: a.slug, ...L("title", a.title), ...L("excerpt", a.excerpt), published_on: a.date, read_minutes: a.readMinutes,
    image_id: photo(i + 1), ...L("category", a.category), ...L("author", a.author), body_ar: a.body.ar, body_en: a.body.en, sort_order: i,
  })),
  reviews: defaultContent.reviews.map((r, i) => ({ id: uuid("reviews", i), ...L("name", r.name), ...L("treatment", r.treatment), ...L("text", r.text), rating: r.rating, avatar_id: i === 0 ? mediaId("photo-small.jpg") : null, review_date: r.date ?? "", sort_order: i })),
  faqs: defaultContent.faqs.map((f, i) => ({ id: uuid("faqs", i), ...L("question", f.question), ...L("answer", f.answer), sort_order: i })),
};

function detail(table: string, d: (typeof defaultContent.technologies)[number], i: number): Row {
  return {
    id: uuid(table, i), ...L("title", d.title), ...L("summary", d.summary),
    description_ar: d.details.ar.join("\n\n"), description_en: d.details.en.join("\n\n"), ...LL("highlights", d.highlights),
    image_id: photo(i), icon: d.icon, sort_order: i,
  };
}

// ── PostgREST + Storage ───────────────────────────────────────────────────
const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", origin);
  const send = (status: number, body: unknown, type = "application/json") => {
    response.writeHead(status, { "content-type": type });
    response.end(type === "application/json" ? JSON.stringify(body) : (body as Buffer));
  };
  const storage = /^\/storage\/v1\/object\/public\/images\/(.+)$/.exec(url.pathname);
  if (storage) {
    const file = files[decodeURIComponent(storage[1])];
    return file ? send(200, file.bytes, file.mime) : send(404, { message: "Object not found" });
  }
  const rest = /^\/rest\/v1\/([a-z_]+)$/.exec(url.pathname);
  if (!rest || request.method !== "GET") return send(404, { message: "not found" });
  let rows = tables[rest[1]];
  if (!rows) return send(404, { code: "42P01", message: `relation "public.${rest[1]}" does not exist` });
  for (const [column, filter] of url.searchParams) {
    if (filter.startsWith("eq.")) rows = rows.filter((row) => String(row[column]) === filter.slice(3));
  }
  const order = url.searchParams.get("order");
  if (order) {
    const [column, direction] = order.split(".");
    rows = [...rows].sort((a, b) => String(a[column] ?? "").localeCompare(String(b[column] ?? ""), "en", { numeric: true }) * (direction === "desc" ? -1 : 1));
  }
  if (request.headers.accept === "application/vnd.pgrst.object+json") {
    return rows.length === 1 ? send(200, rows[0]) : send(406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" });
  }
  send(200, rows);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Fake CMS ready on http://127.0.0.1:${port}, used as ${origin}`);
  console.log(`  NEXT_PUBLIC_SUPABASE_URL=${origin}`);
  console.log("  NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_fake_local_key");
  console.log(`  FAKE_CMS_TARGET=http://127.0.0.1:${port}`);
  console.log("  NODE_OPTIONS=--import=<absolute file URL of tests/support/fake-cms-fetch.mjs>");
});
