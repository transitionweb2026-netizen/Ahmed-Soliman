/*
 * lib/cms/data.ts with no Supabase configuration at all (its own process, so
 * the Supabase client module is loaded without the variables).
 */
import "./support/no-supabase-env";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { getServices, getSiteData, isCmsLive } from "../lib/cms/data";
import { defaultContent, defaultSite } from "../lib/cms/defaults";
import { StrictCmsError } from "../lib/cms/strict";

describe("Supabase not configured", () => {
  afterEach(() => {
    delete process.env.STATIC_EXPORT;
  });

  it("strict mode fails clearly instead of using built-in content", async () => {
    process.env.STATIC_EXPORT = "1";
    await assert.rejects(isCmsLive(), (error: Error) => error instanceof StrictCmsError && /NEXT_PUBLIC_SUPABASE_URL is not set/.test(error.message));
    await assert.rejects(getSiteData(), StrictCmsError);
    await assert.rejects(getServices(), StrictCmsError);
  });

  it("normal mode keeps using the built-in content", async () => {
    assert.equal(await isCmsLive(), false);
    assert.deepEqual((await getSiteData()).settings.name, defaultSite.settings.name);
    assert.deepEqual((await getServices()).map((s) => s.slug), defaultContent.services.map((s) => s.slug));
  });
});
