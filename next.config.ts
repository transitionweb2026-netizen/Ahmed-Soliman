import type { NextConfig } from "next";
import { existsSync } from "node:fs";
import path from "node:path";

// Static export build (STATIC_EXPORT=1): stop before compiling when the CMS
// connection is not configured. The data layer re-checks this and the CMS
// records themselves (lib/cms/strict.ts); this file is kept self-contained.
// Strict CMS mode and the static export are switched on by the same variable,
// so an export can never be built without the strict CMS checks.
const staticExport = process.env.STATIC_EXPORT === "1";
if (staticExport) {
  assertStaticExportEnv();
  assertStaticExportWorkspace();
}

const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname : null;

// Normal build (Vercel, local dev): unchanged.
const nextConfig: NextConfig = {
  // A package-lock.json higher up on the Desktop would otherwise be picked as the root.
  turbopack: { root: process.cwd() },
  images: {
    formats: ["image/webp"],
    qualities: [70, 75, 85],
    remotePatterns: [
      // CMS uploads (Supabase Storage public buckets)
      ...(supabaseHost ? [{ protocol: "https" as const, hostname: supabaseHost, pathname: "/storage/v1/object/public/**" }] : []),
      // Built-in placeholder photography, used only before the CMS is seeded
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
  // The public site is the static copy on aspaincare.com (Hostinger). The pages
  // served from *.vercel.app (next to the admin CMS) are a preview of the CMS
  // content and must stay out of search results. Matched on the host name, so
  // a custom domain pointed at this deployment is never affected.
  async headers() {
    return [
      { source: "/:path*", has: [{ type: "host", value: "(?<sub>.+)\\.vercel\\.app" }], headers: [{ key: "X-Robots-Tag", value: "noindex" }] },
      // Same protections as the static site's .htaccess (deploy/hostinger/public_html), for every page here and the CMS.
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "Content-Security-Policy", value: "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; upgrade-insecure-requests" },
        ],
      },
    ];
  },
};

/**
 * Public website for Hostinger: plain files in out/, no server. Built only by
 * `npm run build:static`, in a temporary copy of the project without the admin
 * CMS and proxy.ts (scripts/static/build-static.mts).
 */
const staticExportConfig: NextConfig = {
  output: "export",
  // Pages are written as folders (/ar/about/index.html), which every static host serves.
  trailingSlash: true,
  // Inlined into browser code too: page links end with "/" (lib/i18n.ts sitePath).
  env: { STATIC_EXPORT: "1" },
  // The temporary copy lives inside the project; its node_modules are the project's.
  turbopack: { root: process.env.STATIC_EXPORT_ROOT || process.cwd() },
  images: {
    // No image server: CMS images are optimized during the build (lib/static-export).
    loader: "custom",
    loaderFile: "./lib/static-export/image-loader.ts",
    // Next.js defaults, written out so the prepared files always match (lib/static-export/media-names.ts).
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [32, 48, 64, 96, 128, 256, 384],
    qualities: [70, 75, 85],
  },
};

export default staticExport ? staticExportConfig : nextConfig;

function fail(message: string): never {
  throw new Error(`[cms:strict] ${message} The static export (STATIC_EXPORT=1) is built from the CMS and never falls back to built-in content.`);
}

function assertStaticExportEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url?.trim()) fail("NEXT_PUBLIC_SUPABASE_URL is not set.");
  let protocol = "";
  try {
    protocol = new URL(url).protocol;
  } catch {
    fail("NEXT_PUBLIC_SUPABASE_URL is not a valid URL (expected https://<project-ref>.supabase.co).");
  }
  if (protocol !== "https:") fail("NEXT_PUBLIC_SUPABASE_URL must be an https URL.");
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!key) fail("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set.");
  // Checked here, before compiling, so a secret can never be compiled into browser code.
  if (isSecretSupabaseKey(key)) {
    fail("NEXT_PUBLIC_SUPABASE_ANON_KEY holds a secret (service-role) key. Use the publishable/anon key: NEXT_PUBLIC_* values are compiled into browser code.");
  }
}

/** The export must be built by `npm run build:static`: without the admin CMS and proxy.ts, with the CMS images prepared. */
function assertStaticExportWorkspace() {
  const howTo = "Build the static site with `npm run build:static` (it builds a temporary copy without the admin CMS).";
  for (const adminPart of ["proxy.ts", path.join("app", "admin")]) {
    if (existsSync(path.join(process.cwd(), adminPart))) fail(`${adminPart} is present, but the static export must not contain the admin CMS. ${howTo}`);
  }
  const manifest = process.env.STATIC_MEDIA_MANIFEST;
  if (!manifest || !existsSync(manifest)) fail(`The CMS images were not prepared (STATIC_MEDIA_MANIFEST). ${howTo}`);
}

/**
 * Supabase secret keys: the `sb_secret_…` format, or a legacy JWT whose role is
 * service_role. Malformed values are simply not secret keys. Same rule as
 * isSecretKey in lib/cms/strict.ts; tests/cms-strict.test.ts keeps them in step.
 */
function isSecretSupabaseKey(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;
  const payload = key.split(".")[1];
  if (!payload) return false;
  try {
    const claims = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    return claims?.role === "service_role";
  } catch {
    return false;
  }
}
