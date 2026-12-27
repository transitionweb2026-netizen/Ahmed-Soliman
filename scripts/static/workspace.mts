/*
 * The temporary build copy for the static export.
 *
 * The project's own files are never moved, renamed or deleted. The public
 * site is copied into a temporary folder outside the project (by default in
 * the system temp folder; STATIC_BUILD_DIR overrides it), without the admin
 * CMS, proxy.ts and the dynamic /api routes, and `next build` runs there.
 * The copy is deleted after the build.
 *
 * Why outside the project: Turbopack looks for proxy.ts/middleware.ts in the
 * project folder and in every folder above it, so a copy inside the project
 * would pick up the project's own proxy.ts. The copy reaches the project's
 * node_modules through a link, and Turbopack's root is set to the closest
 * folder containing both (STATIC_EXPORT_ROOT, read by next.config.ts).
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

/** Paths (relative, "/" separated) left out of the export build; a trailing "/" means a whole folder. */
export const EXCLUDED_PATHS = [
  // Admin CMS: pages, server actions, cookie sessions, uploads.
  "app/admin/",
  "components/admin/",
  "lib/cms/admin.ts",
  "lib/cms/admin-data.ts",
  "lib/cms/upload.ts",
  "lib/supabase/server.ts",
  "lib/supabase/browser.ts",
  // Request-time code: proxy (locale redirect + admin guard) and route handlers (/api/og).
  "proxy.ts",
  "lib/supabase/proxy.ts",
  "app/api/",
  // Not part of the website.
  "tests/",
  "scripts/",
  "supabase/",
  "deploy/",
] as const;

export function isExcluded(file: string): boolean {
  return EXCLUDED_PATHS.some((excluded) => (excluded.endsWith("/") ? file.startsWith(excluded) : file === excluded));
}

/** Tracked and new (not ignored) files of the project, so ignored files such as .env.local are never copied. */
export function projectFiles(root: string): string[] {
  let output: string;
  try {
    output = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    throw new Error(`[static-export] Could not list the project files with git (${error instanceof Error ? error.message : String(error)}). The static build needs git.`);
  }
  return [...new Set(output.split("\0").filter(Boolean))]
    .filter((file) => existsSync(path.join(root, file)) && statSync(path.join(root, file)).isFile())
    .sort();
}

/** Files that must not be copied even when tracked: environment files and anything secret-looking. */
const NEVER_COPY = /(^|\/)\.env(\.|$)|\.pem$|\.key$/i;

/** Files Next.js treats as request-time code when found in the project folder or above it. */
const REQUEST_TIME_FILE = /^(proxy|middleware|instrumentation)\.(tsx?|jsx?|mjs|cjs)$/i;

/** Route files that must be marked static for `output: "export"` (in the copy only; Vercel keeps them as they are). */
const FORCE_STATIC_ROUTES = ["app/sitemap.ts", "app/robots.ts"];

export type Workspace = {
  /** The copy; `next build` runs here. */
  dir: string;
  /** Turbopack root: the closest folder containing the copy and the project's node_modules. */
  turbopackRoot: string;
  files: string[];
};

/** Deterministic per project, so a crashed build's copy is replaced by the next build. */
export function workspaceDir(root: string, parent = process.env.STATIC_BUILD_DIR || os.tmpdir()): string {
  const id = createHash("sha256").update(realpathSync.native(root).toLowerCase()).digest("hex").slice(0, 10);
  return path.join(realpathSync.native(parent), `aspaincare-static-${id}`, "workspace");
}

/** The closest folder containing both paths, or null (e.g. different drives). */
export function commonAncestor(a: string, b: string): string | null {
  for (let candidate = a; ; candidate = path.dirname(candidate)) {
    const relative = path.relative(candidate, b);
    if (!relative.startsWith("..") && !path.isAbsolute(relative)) return candidate;
    if (path.dirname(candidate) === candidate) return null;
  }
}

/** Creates the copy with the public website only. */
export function createWorkspace(root: string, dir = workspaceDir(root)): Workspace {
  removeWorkspace(dir);
  mkdirSync(dir, { recursive: true });

  const files = projectFiles(root).filter((file) => !isExcluded(file) && !NEVER_COPY.test(file));
  for (const file of files) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    cpSync(path.join(root, file), path.join(dir, file));
  }

  // Static hosting cannot render unknown pages on request: only ar and en exist,
  // and only the article and service slugs generateStaticParams knew about at build time.
  // (The project itself keeps dynamicParams on: Vercel re-renders pages after a CMS save.)
  appendExport(dir, "app/[locale]/layout.tsx", "dynamicParams", "export const dynamicParams = false;");
  appendExport(dir, "app/[locale]/articles/[slug]/page.tsx", "dynamicParams", "export const dynamicParams = false;");
  appendExport(dir, "app/[locale]/services/[slug]/page.tsx", "dynamicParams", "export const dynamicParams = false;");
  for (const route of FORCE_STATIC_ROUTES) appendExport(dir, route, "dynamic", 'export const dynamic = "force-static";');

  // The project's node_modules, through a link (a junction on Windows: no admin rights needed).
  const modules = realpathSync.native(path.join(root, "node_modules"));
  symlinkSync(modules, path.join(dir, "node_modules"), "junction");
  const turbopackRoot = commonAncestor(dir, modules);
  if (!turbopackRoot) {
    throw new Error(`[static-export] The build folder ${dir} and the project are on different drives. Set STATIC_BUILD_DIR to a folder on the project's drive.`);
  }

  // Nothing from the admin/proxy side may be in the copy, or in any folder Turbopack searches above it.
  for (const part of ["proxy.ts", "app/admin", "app/api", "components/admin"]) {
    if (existsSync(path.join(dir, part))) throw new Error(`[static-export] ${part} was copied into the export workspace.`);
  }
  for (let folder = dir; ; folder = path.dirname(folder)) {
    const found = readdirSync(folder).filter((name) => REQUEST_TIME_FILE.test(name));
    if (found.length) {
      throw new Error(`[static-export] ${path.join(folder, found[0])} would be built into the static site (Next.js looks for it above the project). Move it, or set STATIC_BUILD_DIR to another folder.`);
    }
    if (folder === turbopackRoot || path.dirname(folder) === folder) break;
  }
  return { dir, turbopackRoot, files };
}

function appendExport(dir: string, file: string, name: string, line: string) {
  const full = path.join(dir, file);
  if (new RegExp(`export const ${name}\\b`).test(readFileSync(full, "utf8"))) {
    throw new Error(`[static-export] ${file} already sets ${name}; update scripts/static/workspace.mts.`);
  }
  appendFileSync(full, `\n// Added by scripts/static/workspace.mts for the static export only.\n${line}\n`);
}

/** Deletes the copy. The node_modules link is removed first, so the project's node_modules are never touched. */
export function removeWorkspace(dir: string): void {
  const link = path.join(dir, "node_modules");
  let stats;
  try {
    stats = lstatSync(link);
  } catch {
    stats = null;
  }
  if (stats) {
    if (!stats.isSymbolicLink()) throw new Error(`[static-export] ${link} is not a link; refusing to delete the build folder.`);
    try {
      unlinkSync(link);
    } catch {
      rmdirSync(link); // Windows junction
    }
  }
  rmSync(dir, { recursive: true, force: true });
  try {
    rmdirSync(path.dirname(dir)); // the per-project folder, when empty
  } catch {
    // not empty or already gone
  }
}
