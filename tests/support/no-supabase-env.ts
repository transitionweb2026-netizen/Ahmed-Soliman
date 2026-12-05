/* Removes the Supabase settings before lib/cms/data.ts is imported, and blocks the network. */
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
delete process.env.STATIC_EXPORT;

globalThis.fetch = (async (input: RequestInfo | URL) => {
  throw new Error(`Test tried to reach ${String(input)}`);
}) as typeof fetch;
