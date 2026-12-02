/**
 * The Supabase client for server code (pages, server actions). Server-only.
 *
 * It reads the signed-in person's session from the request cookies, so every
 * query it makes runs AS that person — the row-level security on `store` then
 * only lets them see their own rows. Keys are the public (publishable) pair;
 * the database, not the key, is what keeps people apart.
 */
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** False in local dev without keys: the store then falls back to a JSON file. */
export const supabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(SUPABASE_URL!, SUPABASE_KEY!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(list) {
        // Server Components can't set cookies — only actions and route
        // handlers can. The proxy refreshes the session, so ignoring is safe.
        try {
          list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {}
      },
    },
  });
}

/**
 * Who is asking, checked with Supabase (not just trusted from the cookie).
 * Memoised per request, so a page that reads four collections asks once.
 */
export const currentUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
});
