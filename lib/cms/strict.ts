/*
 * Strict CMS mode: enabled only for the static export build (STATIC_EXPORT=1).
 *
 * The public site on Hostinger is a static export of one build, so that build
 * must never ship the built-in placeholder content from lib/cms/defaults.ts.
 * In strict mode a missing or unreachable CMS fails the build with a clear
 * message instead of falling back. Normal builds (Vercel, local dev) keep the
 * fallback behaviour and never call these checks.
 *
 * Only public values are involved: the Supabase URL and the publishable (anon)
 * key. Error messages never repeat a key.
 */

/** The only website address a static export may be built for. */
export const PRODUCTION_SITE_URL = "https://aspaincare.com";

export class StrictCmsError extends Error {
  constructor(message: string) {
    super(`[cms:strict] ${message}`);
    this.name = "StrictCmsError";
  }
}

/** True only when STATIC_EXPORT is exactly "1". Read at call time, not at import. */
export function isStrictCms(env: Record<string, string | undefined> = process.env): boolean {
  return env.STATIC_EXPORT === "1";
}

/** Supabase secret keys: the `sb_secret_…` format, or a legacy JWT whose role is service_role. */
export function isSecretKey(key: string): boolean {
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

/** Fails unless the Supabase URL is a valid https URL and a public (non-secret) key is set. */
export function assertSupabaseEnv(url: string | undefined, anonKey: string | undefined): void {
  if (!url?.trim()) {
    throw new StrictCmsError("NEXT_PUBLIC_SUPABASE_URL is not set. The static export is built from the CMS and cannot run without it.");
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new StrictCmsError("NEXT_PUBLIC_SUPABASE_URL is not a valid URL (expected https://<project-ref>.supabase.co).");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new StrictCmsError("NEXT_PUBLIC_SUPABASE_URL must be an https URL without credentials (expected https://<project-ref>.supabase.co).");
  }
  if (!anonKey?.trim()) {
    throw new StrictCmsError("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set. The static export reads the CMS with the public (anon) key.");
  }
  if (isSecretKey(anonKey.trim())) {
    throw new StrictCmsError(
      "NEXT_PUBLIC_SUPABASE_ANON_KEY holds a secret (service-role) key. Use the publishable/anon key: NEXT_PUBLIC_* values are shipped to browsers.",
    );
  }
}

/** "https://aspaincare.com/ " → "https://aspaincare.com". Only surrounding spaces and trailing slashes are removed. */
export function normalizeSiteUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

/** Whitespace, backslashes (browsers read "\" as "/") and control characters. */
const UNSAFE_URL_CHARACTERS = /[\s\\\u0000-\u001f\u007f]/;

/**
 * A page's CMS canonical override, allowed only when it stays on the production
 * site: empty, a root-relative path ("/ar/about"), or an https URL whose parsed
 * host is exactly aspaincare.com (no credentials, no port). Returns the trimmed
 * value, or fails.
 */
export function assertSafeCanonical(value: string, page: string): string {
  const canonical = value.trim();
  if (!canonical) return "";
  function reject(reason: string): never {
    throw new StrictCmsError(
      `The ${page} page canonical URL override (seo_pages.canonical_url) ${JSON.stringify(canonical)} ${reason}. ` +
        `Leave it empty, or use a path like "/ar/about" or a ${PRODUCTION_SITE_URL} URL, then rebuild.`,
    );
  }
  if (UNSAFE_URL_CHARACTERS.test(canonical)) reject("contains spaces, backslashes or control characters");

  if (canonical.startsWith("/")) {
    if (canonical.startsWith("//")) reject("is protocol-relative (//…), which can point to another site");
    if (new URL(canonical, PRODUCTION_SITE_URL).origin !== PRODUCTION_SITE_URL) reject(`does not stay on ${PRODUCTION_SITE_URL}`);
    return canonical;
  }

  // Only "https://…" is read as absolute; "https:host" and other forms are relative or ambiguous to browsers.
  if (!/^https:\/\//i.test(canonical)) reject("is not a path or an https URL");
  const url = parseUrl(canonical);
  if (!url) reject("is not a valid URL");
  if (url.protocol !== "https:" || url.hostname !== new URL(PRODUCTION_SITE_URL).hostname) reject(`is not on ${PRODUCTION_SITE_URL}`);
  if (url.username || url.password) reject("contains credentials");
  if (url.port) reject("contains a port");
  return canonical;
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** Returns the normalized CMS website address, or fails unless it is exactly PRODUCTION_SITE_URL. */
export function assertProductionSiteUrl(value: unknown): string {
  const normalized = typeof value === "string" ? normalizeSiteUrl(value) : "";
  if (normalized !== PRODUCTION_SITE_URL) {
    const current = typeof value === "string" && value.trim() ? JSON.stringify(value) : "empty";
    throw new StrictCmsError(
      `The CMS website address (site_settings.site_url) is ${current}, but the static export must be built for ${PRODUCTION_SITE_URL}. ` +
        "Set it in the CMS under Settings → Website address, then rebuild.",
    );
  }
  return normalized;
}
