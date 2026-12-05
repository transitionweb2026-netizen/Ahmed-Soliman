/*
 * Environment for the static export build.
 *
 * Only two public values are needed: the Supabase URL and the publishable
 * (anon) key. They come from the shell, or else from .env.local — where only
 * those two lines are parsed: every other line (service-role key, database
 * password, …) is dropped unparsed, so no secret value is ever read into the
 * build. Secret names are also removed from the environment handed to
 * `next build`.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

export const PUBLIC_ENV_NAMES = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;

/** Names that must never reach the static build (matched case-insensitively). */
const SECRET_NAME = /SERVICE_ROLE|SECRET|PASSWORD|DB_URL|DATABASE_URL|PRIVATE|TOKEN/i;

/** A line that sets one of PUBLIC_ENV_NAMES (optionally with `export`). */
const PUBLIC_LINE = /^\s*(?:export\s+)?NEXT_PUBLIC_SUPABASE_(?:URL|ANON_KEY)\s*=/;

export type PublicEnv = Record<(typeof PUBLIC_ENV_NAMES)[number], string>;

/** An environment such as process.env (plain record, so tests can pass a partial one). */
type Env = Record<string, string | undefined>;

/** Only the lines of an env file that set the two public Supabase values; all other lines are dropped unparsed. */
export function publicEnvLines(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => PUBLIC_LINE.test(line))
    .join("\n");
}

/** The two public Supabase values: from the shell when set, otherwise from <root>/.env.local. */
export function readPublicEnv(root: string, env: Env = process.env): PublicEnv {
  const file = path.join(root, ".env.local");
  const fromFile = existsSync(file) ? parseEnv(publicEnvLines(readFileSync(file, "utf8"))) : {};
  const result = {} as PublicEnv;
  for (const name of PUBLIC_ENV_NAMES) result[name] = (env[name] ?? fromFile[name] ?? "").trim();
  return result;
}

/** The environment for `next build`: the current one without secret names, plus the given values. */
export function buildEnv(extra: Record<string, string>, env: Env = process.env): NodeJS.ProcessEnv {
  const result: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(env)) {
    if (SECRET_NAME.test(name) && !name.startsWith("NEXT_PUBLIC_")) continue;
    result[name] = value;
  }
  delete result.STATIC_MEDIA_COLLECT;
  return { ...result, ...extra } as NodeJS.ProcessEnv;
}
