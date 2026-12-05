/*
 * An in-memory stand-in for Supabase's REST API, installed as the global fetch.
 * Import it before lib/cms/data.ts: the Supabase client reads these env values
 * when it is created. Requests to any other host fail, so a test can never
 * reach a real project.
 */

type Row = Record<string, unknown>;

export const FAKE_SUPABASE_URL = "https://fake-project.supabase.invalid";

process.env.NEXT_PUBLIC_SUPABASE_URL = FAKE_SUPABASE_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "sb_publishable_fake_test_key";
delete process.env.STATIC_EXPORT;

export const fake = {
  /** Table name → rows the fake returns (eq. filters are applied). */
  tables: {} as Record<string, Row[]>,
  /** Every request fails like a network error. */
  unreachable: false,
  /** Tables whose queries return a database error. */
  failing: new Set<string>(),
};

export function resetFake(tables: Record<string, Row[]>) {
  fake.tables = tables;
  fake.unreachable = false;
  fake.failing = new Set();
}

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.origin !== FAKE_SUPABASE_URL) throw new Error(`Test tried to reach ${url.origin}`);
  if (fake.unreachable) throw new TypeError("fetch failed");

  const table = url.pathname.replace(/^\/rest\/v1\//, "");
  if (fake.failing.has(table)) {
    return Response.json({ code: "42P01", message: `relation "public.${table}" does not exist` }, { status: 500 });
  }
  let rows = fake.tables[table] ?? [];
  for (const [column, filter] of url.searchParams) {
    if (filter.startsWith("eq.")) rows = rows.filter((row) => String(row[column]) === filter.slice(3));
  }
  // .single() asks for one object; everything else (incl. .maybeSingle()) gets an array.
  if (request.headers.get("accept") === "application/vnd.pgrst.object+json") {
    return rows.length === 1
      ? Response.json(rows[0])
      : Response.json({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" }, { status: 406 });
  }
  return Response.json(rows);
}) as typeof fetch;

export const MEDIA_ID = "00000000-0000-4000-8000-000000000001";
export const PAGE_KEYS = ["home", "about", "services", "videos", "articles", "contact"] as const;

/** A complete, seeded CMS whose website address is the production domain (with a trailing slash). */
export function healthyCms(): Record<string, Row[]> {
  return {
    site_settings: [{ id: 1, site_name_ar: "الاسم من الـ CMS", site_name_en: "Name from the CMS", site_url: "https://aspaincare.com/" }],
    contact_info: [{ id: 1, phone: "01000000000", whatsapp_number: "201000000000", email: "cms@example.com" }],
    social_links: [],
    nav_items: [],
    media: [
      {
        id: MEDIA_ID,
        public_url: `${FAKE_SUPABASE_URL}/storage/v1/object/public/images/hero.jpg`,
        alt_ar: "",
        alt_en: "",
        mime_type: "image/jpeg",
        duration_seconds: null,
      },
    ],
    heroes: PAGE_KEYS.map((page) => ({ page_key: page, image_id: MEDIA_ID, title_en: `CMS ${page} hero` })),
    seo_pages: PAGE_KEYS.map((page) => ({ page_key: page, title_en: `CMS ${page} SEO` })),
    services: [{ id: "service-1", slug: "cms-service", title_en: "CMS service" }],
    service_images: [],
  };
}
