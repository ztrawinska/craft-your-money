"use server";

/**
 * Sign-in actions for /login. Each one talks to Supabase Auth as the visitor,
 * then redirects: success goes to the dashboard, a problem comes back to
 * /login with a short `error` code that the page turns into a calm sentence.
 * (`redirect` throws by design, so it always sits outside any try/catch.)
 */
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const MIN_PASSWORD = 8;

function field(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v.trim() : "";
}

export async function signIn(formData: FormData) {
  const email = field(formData, "email");
  const password = field(formData, "password");
  if (!email || !password) redirect("/login?error=missing");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect("/login?error=invalid");
  redirect("/dashboard");
}

export async function signUp(formData: FormData) {
  const email = field(formData, "email");
  const password = field(formData, "password");
  if (!email || !password) redirect("/login?mode=signup&error=missing");
  if (password.length < MIN_PASSWORD) redirect("/login?mode=signup&error=short");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) {
    redirect(`/login?mode=signup&error=${error.code === "user_already_exists" ? "exists" : "signup"}`);
  }
  // With "Confirm email" switched off Supabase hands back a session straight
  // away. No session means confirmation is still on: say so rather than
  // dropping the person on a page they can't open.
  if (!data.session) redirect("/login?error=confirm");
  redirect("/dashboard");
}

/** The portfolio demo: an anonymous account, seeded with the sample shop on first read. */
export async function startDemo() {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInAnonymously();
  if (error) redirect("/login?error=demo");
  redirect("/dashboard");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
