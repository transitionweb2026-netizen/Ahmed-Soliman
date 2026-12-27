/*
 * Builds the public website as static files for Hostinger: out/
 *
 *   npm run build:static                    (add -- --keep-workspace to inspect the build copy)
 *
 * 1. Checks the public Supabase settings (shell, or the two NEXT_PUBLIC_SUPABASE_*
 *    lines of .env.local; no other line is parsed) and the CMS (strict mode).
 * 2. Lists the CMS images the pages use and prepares optimized local files.
 * 3. Copies the public site, without the admin CMS, proxy.ts and /api, into a
 *    temporary folder (scripts/static/workspace.mts) and runs `next build`
 *    there with STATIC_EXPORT=1 (output: "export"). The project's own files
 *    are not touched; the copy is deleted afterwards.
 * 4. Adds the quality-85 image files, the branded 404 page, the "/" entry page
 *    and the Hostinger .htaccess files, then validates everything.
 *
 * The normal `npm run build` (Vercel) is not affected. Nothing is uploaded.
 * Needs the react-server condition (see package.json), because step 1 runs the
 * same data layer the pages use.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertSupabaseEnv, PRODUCTION_SITE_URL } from "../../lib/cms/strict";
import { parseResponsivePath, type ManifestEntry } from "../../lib/static-export/media-names";
import { buildEnv, readPublicEnv } from "./env.mts";
import { addFlatSegmentPayloads, copyHostingFiles, NOT_FOUND_ROUTE, writeEntryPage, writeNotFoundPage } from "./finalize.mts";
import { addHighQualityFiles, prepareImages } from "./prepare-images.mts";
import { printReport, validateExport } from "./validate-export.mts";
import { createWorkspace, removeWorkspace } from "./workspace.mts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const stateDir = path.join(root, ".static-export");
const cacheDir = path.join(stateDir, "cache");
const manifestFile = path.join(stateDir, "media-manifest.json");
const outDir = path.join(root, "out");
const keepWorkspace = process.argv.includes("--keep-workspace");
const started = Date.now();
const step = (message: string) => console.log(`\n▸ ${message}`);
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;

let workspaceDir: string | null = null;
try {
  // 1. Public settings only; strict CMS mode for everything below.
  step("Checking the Supabase settings (public URL and publishable key only)");
  const publicEnv = readPublicEnv(root);
  assertSupabaseEnv(publicEnv.NEXT_PUBLIC_SUPABASE_URL, publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  Object.assign(process.env, publicEnv, { STATIC_EXPORT: "1", STATIC_MEDIA_COLLECT: "1", NEXT_PUBLIC_SITE_URL: PRODUCTION_SITE_URL });
  console.log(`  Supabase: ${new URL(publicEnv.NEXT_PUBLIC_SUPABASE_URL).host}`);

  // 2. CMS images used by the public pages → optimized local files.
  step("Reading the CMS and listing the images the public pages use");
  const { collectPublicImages } = await import("./collect-images.mts");
  const images = await collectPublicImages(publicEnv.NEXT_PUBLIC_SUPABASE_URL);
  console.log(`  ${images.length} image(s)`);

  step("Downloading and optimizing the images");
  const prepared = await prepareImages({ images, cacheDir, log: console.log });
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(manifestFile, `${JSON.stringify(prepared.manifest, null, 2)}\n`);

  // 3. Public-only copy of the project, then `next build` with output: "export".
  step("Creating the public-only build copy");
  const workspace = createWorkspace(root);
  workspaceDir = workspace.dir;
  console.log(`  ${workspace.dir}`);
  writeNotFoundRoute(workspace.dir);
  const mediaDir = path.join(workspace.dir, "public", "media");
  mkdirSync(mediaDir, { recursive: true });
  for (const [publicPath, file] of prepared.files) cpSync(file, path.join(mediaDir, path.posix.basename(publicPath)));
  console.log(`  ${workspace.files.length} files copied; left out: app/admin, components/admin, proxy.ts, app/api and other admin-only modules`);

  step("next build (STATIC_EXPORT=1, output: export)");
  const build = spawnSync(process.execPath, [path.join(root, "node_modules", "next", "dist", "bin", "next"), "build"], {
    cwd: workspace.dir,
    stdio: "inherit",
    env: buildEnv({
      ...publicEnv,
      STATIC_EXPORT: "1",
      STATIC_EXPORT_ROOT: workspace.turbopackRoot,
      STATIC_MEDIA_MANIFEST: manifestFile,
      NEXT_PUBLIC_SITE_URL: PRODUCTION_SITE_URL,
      NEXT_TELEMETRY_DISABLED: "1",
    }),
  });
  if (build.status !== 0) throw new Error(`next build failed (exit code ${build.status ?? build.signal}).`);
  const builtOut = path.join(workspace.dir, "out");

  // 4. Quality-85 files for the images the pages request at quality={85}.
  step("Adding the quality-85 image files and the static-host files");
  const highKeys = new Set<string>();
  for (const file of listFiles(builtOut).filter((f) => /\.(html|txt)$/.test(f))) {
    for (const match of readFileSync(path.join(builtOut, file), "utf8").matchAll(/\/media\/[a-z0-9-]+\.\d+w\.q85\.webp/g)) {
      highKeys.add(parseResponsivePath(match[0])!.key);
    }
  }
  const entriesByKey = new Map<string, ManifestEntry>(
    Object.values(prepared.manifest.images).flatMap((entry) => {
      const ref = parseResponsivePath(entry.src);
      return ref ? [[ref.key, entry] as const] : [];
    }),
  );
  const unknown = [...highKeys].filter((key) => !entriesByKey.has(key));
  if (unknown.length) throw new Error(`Pages request quality-85 files of unknown images: ${unknown.join(", ")}`);
  const highFiles = await addHighQualityFiles([...highKeys].map((key) => entriesByKey.get(key)!), cacheDir);
  for (const [publicPath, file] of highFiles) cpSync(file, path.join(builtOut, "media", path.posix.basename(publicPath)));
  console.log(`  ${highKeys.size} image(s) at quality 85 (${highFiles.size} files)`);

  writeNotFoundPage(builtOut);
  writeEntryPage(builtOut);
  console.log(`  ${addFlatSegmentPayloads(builtOut)} navigation data file(s) also written under the names the browser requests`);
  copyHostingFiles(root, builtOut);

  rmSync(outDir, { recursive: true, force: true });
  cpSync(builtOut, outDir, { recursive: true });

  // 5. Validate the result.
  step("Validating out/");
  const report = validateExport(outDir, {
    manifest: prepared.manifest,
    supabaseUrl: publicEnv.NEXT_PUBLIC_SUPABASE_URL,
  });
  printReport(report);

  const sourceBytes = prepared.stats.reduce((sum, s) => sum + s.sourceBytes, 0);
  const largestBytes = prepared.stats.reduce((sum, s) => sum + s.largestFileBytes, 0);
  console.log(
    `\nImages: ${prepared.stats.length} source image(s), ${mb(sourceBytes)} as uploaded → largest optimized file of each: ${mb(largestBytes)} in total; ` +
      `${prepared.files.size + highFiles.size} files in out/media.`,
  );
  if (report.errors.length) throw new Error("The static export did not pass validation (see the errors above). out/ must not be published.");
  console.log(`\nStatic website ready in out/ (${((Date.now() - started) / 1000).toFixed(0)} s). Nothing was uploaded.`);
} catch (error) {
  console.error(`\n✖ ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (workspaceDir && !keepWorkspace) removeWorkspace(workspaceDir);
}

/** The branded 404 page, as a page of the export copy only (finalize.mts turns it into 404.html). */
function writeNotFoundRoute(dir: string) {
  const routeDir = path.join(dir, "app", "[locale]", NOT_FOUND_ROUTE);
  if (existsSync(routeDir)) throw new Error(`app/[locale]/${NOT_FOUND_ROUTE} already exists.`);
  mkdirSync(routeDir, { recursive: true });
  writeFileSync(
    path.join(routeDir, "page.tsx"),
    `// Written by scripts/static/build-static.mts for the static export only: becomes out/404.html.
import type { Metadata } from "next";
import { getDictionary } from "@/lib/dictionary";
import { isLocale } from "@/lib/i18n";
import NotFound from "../not-found";

export async function generateMetadata({ params }: PageProps<"/[locale]/${NOT_FOUND_ROUTE}">): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: isLocale(locale) ? getDictionary(locale).common.notFoundTitle : "404",
    robots: { index: false, follow: false },
    alternates: {},
    openGraph: null,
    twitter: null,
  };
}

export default NotFound;
`,
  );
}

function listFiles(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join("/")];
  });
}
