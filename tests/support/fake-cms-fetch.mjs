/*
 * Test-only fetch hook for the end-to-end static build against the local fake
 * CMS (tests/support/fake-cms-server.mts). Loaded into every build process
 * with NODE_OPTIONS=--import=<this file>; does nothing unless FAKE_CMS_TARGET
 * is set. Requests to https://fake-cms.invalid (a reserved name that never
 * resolves) go to the local server; every other request is unchanged.
 */
const FAKE_ORIGIN = "https://fake-cms.invalid";
const target = process.env.FAKE_CMS_TARGET;

if (target && /^http:\/\/127\.0\.0\.1:\d+$/.test(target)) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = function fakeCmsFetch(input, init) {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(`${FAKE_ORIGIN}/`)) return realFetch(input, init);
    const local = target + url.slice(FAKE_ORIGIN.length);
    return input instanceof Request ? realFetch(new Request(local, input), init) : realFetch(local, init);
  };
}
