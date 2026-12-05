/* The strict-mode checks (lib/cms/strict.ts) and the early check in next.config.ts. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it } from "node:test";
import {
  assertProductionSiteUrl,
  assertSafeCanonical,
  assertSupabaseEnv,
  isSecretKey,
  isStrictCms,
  normalizeSiteUrl,
  PRODUCTION_SITE_URL,
  StrictCmsError,
} from "../lib/cms/strict";

const jwt = (claims: object) => `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`;
const PROJECT_URL = "https://abcdefghijklmnop.supabase.co";

describe("isStrictCms", () => {
  it('is on only when STATIC_EXPORT is exactly "1"', () => {
    assert.equal(isStrictCms({ STATIC_EXPORT: "1" }), true);
    for (const value of [undefined, "", "0", "true", "yes", " 1"]) assert.equal(isStrictCms({ STATIC_EXPORT: value }), false, String(value));
  });
});

describe("assertSupabaseEnv", () => {
  it("accepts an https project URL with a publishable or anon key", () => {
    assert.doesNotThrow(() => assertSupabaseEnv(PROJECT_URL, "sb_publishable_abc123"));
    assert.doesNotThrow(() => assertSupabaseEnv(PROJECT_URL, jwt({ role: "anon" })));
  });

  const cases: Array<[string, string | undefined, string | undefined, RegExp]> = [
    ["a missing URL", undefined, "sb_publishable_abc123", /NEXT_PUBLIC_SUPABASE_URL is not set/],
    ["a blank URL", "   ", "sb_publishable_abc123", /NEXT_PUBLIC_SUPABASE_URL is not set/],
    ["an invalid URL", "not a url", "sb_publishable_abc123", /NEXT_PUBLIC_SUPABASE_URL is not a valid URL/],
    ["an http URL", "http://abcdefghijklmnop.supabase.co", "sb_publishable_abc123", /must be an https URL/],
    ["a URL with credentials", "https://user:pass@abcdefghijklmnop.supabase.co", "sb_publishable_abc123", /without credentials/],
    ["a missing key", PROJECT_URL, undefined, /NEXT_PUBLIC_SUPABASE_ANON_KEY is not set/],
    ["a blank key", PROJECT_URL, "  ", /NEXT_PUBLIC_SUPABASE_ANON_KEY is not set/],
    ["a secret key", PROJECT_URL, "sb_secret_abc123", /secret \(service-role\) key/],
    ["a service-role JWT", PROJECT_URL, jwt({ role: "service_role" }), /secret \(service-role\) key/],
  ];
  for (const [name, url, key, expected] of cases) {
    it(`rejects ${name}`, () => {
      assert.throws(() => assertSupabaseEnv(url, key), (error: Error) => error instanceof StrictCmsError && expected.test(error.message));
    });
  }

  it("never repeats the key in its message", () => {
    for (const key of ["sb_secret_abc123", jwt({ role: "service_role" })]) {
      assert.throws(() => assertSupabaseEnv(PROJECT_URL, key), (error: Error) => !error.message.includes(key));
    }
  });
});

describe("isSecretKey", () => {
  it("recognises secret keys only", () => {
    assert.equal(isSecretKey("sb_secret_abc"), true);
    assert.equal(isSecretKey(jwt({ role: "service_role" })), true);
    assert.equal(isSecretKey(jwt({ role: "anon" })), false);
    assert.equal(isSecretKey("sb_publishable_abc"), false);
    assert.equal(isSecretKey("not.a-valid.jwt"), false);
  });
});

describe("production website address", () => {
  it("normalizes surrounding spaces and trailing slashes only", () => {
    assert.equal(normalizeSiteUrl("https://aspaincare.com/"), "https://aspaincare.com");
    assert.equal(normalizeSiteUrl("  https://aspaincare.com//  "), "https://aspaincare.com");
    assert.equal(normalizeSiteUrl("https://aspaincare.com/ar/"), "https://aspaincare.com/ar");
  });

  it("accepts exactly https://aspaincare.com (with or without a trailing slash)", () => {
    for (const value of ["https://aspaincare.com", "https://aspaincare.com/", " https://aspaincare.com/ "]) {
      assert.equal(assertProductionSiteUrl(value), PRODUCTION_SITE_URL);
    }
  });

  const rejected = [
    undefined,
    null,
    42,
    "",
    "   ",
    "http://aspaincare.com",
    "https://www.aspaincare.com",
    "https://aspaincare.com/ar",
    "https://aspaincare.com.evil.example",
    "HTTPS://ASPAINCARE.COM",
    "https://ahmed-soliman223.vercel.app",
    "https://drahmedsoliman.com",
  ];
  for (const value of rejected) {
    it(`rejects ${JSON.stringify(value) ?? String(value)}`, () => {
      assert.throws(() => assertProductionSiteUrl(value), (error: Error) => error instanceof StrictCmsError && /site_settings\.site_url/.test(error.message));
    });
  }
});

describe("assertSafeCanonical (canonical URL override)", () => {
  it("accepts an empty override", () => {
    assert.equal(assertSafeCanonical("", "home"), "");
    assert.equal(assertSafeCanonical("   ", "home"), "");
  });

  it("accepts safe root-relative paths", () => {
    for (const path of ["/", "/ar", "/en/about", "/ar/services#treatments", "/ar/articles?page=2", "/%2F%2Fevil.example"]) {
      assert.equal(assertSafeCanonical(path, "home"), path);
    }
  });

  it("accepts https URLs on aspaincare.com", () => {
    for (const url of ["https://aspaincare.com", "https://aspaincare.com/", "https://aspaincare.com/ar/about", "https://ASPAINCARE.com/en", "https://aspaincare.com:443/ar"]) {
      assert.equal(assertSafeCanonical(url, "home"), url);
    }
    assert.equal(assertSafeCanonical("  https://aspaincare.com/ar  ", "home"), "https://aspaincare.com/ar");
  });

  const rejected: Array<[string, string]> = [
    ["the vercel.app address", "https://ahmed-soliman223.vercel.app/ar"],
    ["another domain", "https://evil.example/ar"],
    ["a look-alike subdomain", "https://aspaincare.com.evil.example/ar"],
    ["a sub-domain of aspaincare.com", "https://www.aspaincare.com/ar"],
    ["a trailing-dot host", "https://aspaincare.com./ar"],
    ["an encoded-dot host", "https://aspaincare.com%2eevil.example/ar"],
    ["userinfo that hides the real host", "https://aspaincare.com@evil.example/ar"],
    ["a fragment trick", "https://evil.example#@aspaincare.com"],
    ["credentials", "https://user:pass@aspaincare.com/ar"],
    ["a non-default port", "https://aspaincare.com:8443/ar"],
    ["http", "http://aspaincare.com/ar"],
    ["a protocol-relative URL", "//evil.example/ar"],
    ["a protocol-relative URL to our own host", "//aspaincare.com/ar"],
    ["a backslash path", "/\\evil.example/ar"],
    ["backslashes in a URL", "https://aspaincare.com\\@evil.example"],
    ["a scheme without slashes", "https:aspaincare.com/ar"],
    ["a javascript: URL", "javascript:alert(1)"],
    ["a bare host", "aspaincare.com/ar"],
    ["a malformed URL", "https://"],
    ["a malformed host", "https://aspa incare.com/ar"],
    ["a newline", "/ar\n/about"],
    ["a tab inside the host", "https://aspa\tincare.com/ar"],
  ];
  for (const [name, value] of rejected) {
    it(`rejects ${name}`, () => {
      assert.throws(
        () => assertSafeCanonical(value, "about"),
        (error: Error) => error instanceof StrictCmsError && /about page canonical URL override/.test(error.message),
      );
    });
  }
});

/**
 * A stand-in for the static build's temporary copy: no proxy.ts or app/admin,
 * and a prepared image manifest (next.config.ts requires both for STATIC_EXPORT=1).
 */
const exportCopy = mkdtempSync(path.join(os.tmpdir(), "next-config-test-"));
const exportManifest = path.join(exportCopy, "media-manifest.json");
writeFileSync(exportManifest, '{"version":1,"images":{}}');

/**
 * Loads next.config.ts in a fresh Node process with exactly these settings,
 * from the given folder (default: the stand-in build copy). Prints the config.
 */
function loadConfig(env: Record<string, string>, cwd = exportCopy) {
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  for (const key of ["STATIC_EXPORT", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NODE_TEST_CONTEXT", "STATIC_MEDIA_MANIFEST", "STATIC_EXPORT_ROOT"]) {
    delete childEnv[key];
  }
  Object.assign(childEnv, { STATIC_MEDIA_MANIFEST: exportManifest }, env);
  const config = pathToFileURL(path.join(process.cwd(), "next.config.ts")).href;
  // tsx loads next.config.ts through CommonJS interop: the config is default.default.
  const script = `const m = await import(${JSON.stringify(config)}); console.log(JSON.stringify(m.default?.default ?? m.default));`;
  // tsx by absolute path: the child runs from another folder.
  const tsx = pathToFileURL(path.join(process.cwd(), "node_modules", "tsx", "dist", "loader.mjs")).href;
  return spawnSync(process.execPath, ["--import", tsx, "--input-type=module", "-e", script], {
    cwd,
    env: childEnv,
    encoding: "utf8",
  });
}

describe("next.config.ts early check", () => {

  it("loads normally without STATIC_EXPORT, even with no Supabase settings", () => {
    assert.equal(loadConfig({}).status, 0);
  });

  it("loads in strict mode when the Supabase settings are valid", () => {
    const result = loadConfig({ STATIC_EXPORT: "1", NEXT_PUBLIC_SUPABASE_URL: PROJECT_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_abc123" });
    assert.equal(result.status, 0, result.stderr);
  });

  const failures: Array<[string, Record<string, string>, RegExp]> = [
    ["the URL is missing", { NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_abc123" }, /\[cms:strict\] NEXT_PUBLIC_SUPABASE_URL is not set/],
    ["the URL is invalid", { NEXT_PUBLIC_SUPABASE_URL: "not-a-url", NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_abc123" }, /\[cms:strict\] NEXT_PUBLIC_SUPABASE_URL is not a valid URL/],
    ["the URL is not https", { NEXT_PUBLIC_SUPABASE_URL: "http://abcdefghijklmnop.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_abc123" }, /\[cms:strict\] NEXT_PUBLIC_SUPABASE_URL must be an https URL/],
    ["the key is missing", { NEXT_PUBLIC_SUPABASE_URL: PROJECT_URL }, /\[cms:strict\] NEXT_PUBLIC_SUPABASE_ANON_KEY is not set/],
  ];
  for (const [name, env, expected] of failures) {
    it(`stops a strict build when ${name}`, () => {
      const result = loadConfig({ STATIC_EXPORT: "1", ...env });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, expected);
    });
  }

  const secretKeys: Array<[string, string]> = [
    ["an sb_secret_ key", "sb_secret_FAKE0nly4Tests_x9Qw"],
    ["a service-role JWT", jwt({ iss: "supabase", ref: "abcdefghijklmnop", role: "service_role" })],
  ];
  for (const [name, key] of secretKeys) {
    it(`stops a strict build before compiling when the public key is ${name}, without printing it`, () => {
      const result = loadConfig({ STATIC_EXPORT: "1", NEXT_PUBLIC_SUPABASE_URL: PROJECT_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: key });
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /\[cms:strict\] NEXT_PUBLIC_SUPABASE_ANON_KEY holds a secret \(service-role\) key/);
      const output = result.stdout + result.stderr;
      for (const part of [key, ...key.split(".").filter((p) => p.length > 8)]) assert.ok(!output.includes(part), "the key must not be printed");
    });
  }

  it("does not treat malformed JWT-like values as secret keys (and does not crash on them)", () => {
    for (const key of ["a.b.c", "x.%%%not-base64%%%.y", `x.${Buffer.from("not json").toString("base64url")}.y`, `x.${Buffer.from("42").toString("base64url")}.y`, "x..y"]) {
      const result = loadConfig({ STATIC_EXPORT: "1", NEXT_PUBLIC_SUPABASE_URL: PROJECT_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: key });
      assert.equal(result.status, 0, `${key}: ${result.stderr}`);
    }
  });

  it("uses the same secret-key rule as lib/cms/strict.ts", () => {
    const keys = ["sb_secret_abc", "sb_publishable_abc", jwt({ role: "service_role" }), jwt({ role: "anon" }), jwt({ role: "authenticated" }), "a.b.c"];
    for (const key of keys) {
      const result = loadConfig({ STATIC_EXPORT: "1", NEXT_PUBLIC_SUPABASE_URL: PROJECT_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: key });
      assert.equal(result.status !== 0, isSecretKey(key), key);
    }
  });

  it("ignores a secret key outside strict mode (normal builds unchanged)", () => {
    const result = loadConfig({ NEXT_PUBLIC_SUPABASE_URL: PROJECT_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_secret_abc" });
    assert.equal(result.status, 0, result.stderr);
  });
});

describe("next.config.ts static export settings (STATIC_EXPORT=1 only)", () => {
  const strictEnv = { STATIC_EXPORT: "1", NEXT_PUBLIC_SUPABASE_URL: PROJECT_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_abc123" };
  const config = (env: Record<string, string>, cwd?: string) => {
    const result = loadConfig(env, cwd);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout.trim().split("\n").pop()!);
  };

  it("exports static files with trailing-slash URLs and the build-time image loader", () => {
    const c = config(strictEnv);
    assert.equal(c.output, "export");
    assert.equal(c.trailingSlash, true);
    assert.deepEqual(c.env, { STATIC_EXPORT: "1" });
    assert.equal(c.images.loader, "custom");
    assert.equal(c.images.loaderFile, "./lib/static-export/image-loader.ts");
  });

  it("uses the same image widths as the prepared files (lib/static-export/media-names.ts)", async () => {
    const { DEVICE_SIZES, IMAGE_SIZES } = await import("../lib/static-export/media-names");
    const c = config(strictEnv);
    assert.deepEqual(c.images.deviceSizes, [...DEVICE_SIZES]);
    assert.deepEqual(c.images.imageSizes, [...IMAGE_SIZES]);
  });

  it("keeps the normal (Vercel) config exactly as before without STATIC_EXPORT", () => {
    const c = config({ NEXT_PUBLIC_SUPABASE_URL: PROJECT_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_abc123" });
    assert.equal(c.output, undefined);
    assert.equal(c.trailingSlash, undefined);
    assert.equal(c.env, undefined);
    assert.deepEqual(c.images, {
      formats: ["image/webp"],
      qualities: [70, 75, 85],
      remotePatterns: [
        { protocol: "https", hostname: "abcdefghijklmnop.supabase.co", pathname: "/storage/v1/object/public/**" },
        { protocol: "https", hostname: "images.unsplash.com" },
      ],
    });
  });

  it("refuses a static export of the project folder itself (proxy.ts and app/admin are there)", () => {
    const result = loadConfig(strictEnv, process.cwd());
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /proxy\.ts is present, but the static export must not contain the admin CMS[\s\S]*npm run build:static/);
  });

  it("refuses a static export when the CMS images were not prepared", () => {
    const result = loadConfig({ ...strictEnv, STATIC_MEDIA_MANIFEST: path.join(exportCopy, "missing.json") });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /The CMS images were not prepared/);
  });
});
