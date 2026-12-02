/**
 * Sign in / create account (/login). One screen, two modes (`?mode=signup`),
 * so the page stays a plain Server Component: the forms post straight to the
 * server actions, no client state. One primary button; the demo is the
 * quiet ghost beside it, the way a secondary action sits next to a primary.
 */
import Link from "next/link";
import { Button } from "@/components/Button";
import { Input } from "@/components/ui/input";
import { signIn, signUp, startDemo } from "./actions";

const MESSAGES: Record<string, string> = {
  missing: "Add your email and a password to continue.",
  invalid: "That email and password don't match. Have another go.",
  short: "Choose a password with at least 8 characters.",
  exists: "There's already an account with that email. Try signing in instead.",
  signup: "We couldn't create your account just now. Please try again.",
  confirm: "Check your email to confirm your account, then sign in.",
  demo: "We couldn't start the demo just now. Please try again.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; error?: string }>;
}) {
  const { mode, error } = await searchParams;
  const isSignUp = mode === "signup";
  const message = error ? MESSAGES[error] : undefined;

  return (
    <main className="mx-auto flex w-full max-w-[430px] flex-1 flex-col gap-8 px-6 py-16">
      <div className="flex flex-col gap-2">
        <h1 className="font-serif text-title">Craft Your Money</h1>
        <p className="font-sans text-body-sm text-ink/62">
          Know what each piece really earns you.
        </p>
      </div>

      <form action={isSignUp ? signUp : signIn} className="flex flex-col gap-6">
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-2 font-sans text-label-sm text-ink/62">
            Email
            <Input
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              required
            />
          </label>
          <label className="flex flex-col gap-2 font-sans text-label-sm text-ink/62">
            Password
            <Input
              name="password"
              type="password"
              autoComplete={isSignUp ? "new-password" : "current-password"}
              minLength={isSignUp ? 8 : undefined}
              required
            />
          </label>
        </div>

        {message && (
          <p role="alert" className="font-sans text-body-sm text-ink">
            {message}
          </p>
        )}

        <Button variant="primary" type="submit">
          {isSignUp ? "Create account" : "Sign in"}
        </Button>

        <p className="font-sans text-body-sm text-ink/62">
          {isSignUp ? "Already have an account? " : "New here? "}
          <Link
            href={isSignUp ? "/login" : "/login?mode=signup"}
            className="text-clay-deep underline underline-offset-2"
          >
            {isSignUp ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </form>

      <form action={startDemo} className="flex flex-col gap-3 border-t border-ink/7 pt-6">
        <p className="font-sans text-body-sm text-ink/62">
          Just looking? Explore a sample shop. It&rsquo;s yours alone to change, and no account is needed.
        </p>
        <Button variant="ghost" type="submit">
          Try the demo
        </Button>
      </form>
    </main>
  );
}
