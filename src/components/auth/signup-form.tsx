
"use client";

import { PasswordInput } from "@/components/auth/password-input";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { usernameSchema } from "@/lib/validation/username";
import { accountEmailSchema } from "@/lib/validation/identity";

type UsernameAvailability = {
  username: string;
  status: "checking" | "available" | "taken" | "unavailable";
};

export default function SignupForm({ requiresEmail }: { requiresEmail: boolean }) {
  const router = useRouter();

  // [Signup UI → Signup API]
  // Local state manages only form values and UI feedback.
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [verification, setVerification] = useState<{ username: string; email: string; password: string; startedAt: number } | null>(null);
  const [verificationStopped, setVerificationStopped] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [availability, setAvailability] = useState<UsernameAvailability | null>(null);
  const parsedUsername = usernameSchema.safeParse(username);
  const validUsername = parsedUsername.success ? parsedUsername.data : null;
  const availabilityStatus = availability?.username === validUsername
    ? availability.status
    : "checking";
  const isUsernameTaken = validUsername !== null && availabilityStatus === "taken";
  const usernameMessage = username.length === 0
    ? ""
    : !parsedUsername.success
      ? parsedUsername.error.issues[0]?.message ?? "Enter a valid username."
      : availabilityStatus === "available"
        ? "Username is available."
        : availabilityStatus === "taken"
          ? "Username already taken. Choose another one."
          : availabilityStatus === "unavailable"
            ? "Availability could not be checked. You can still try creating your account."
            : "Checking username availability…";

  useEffect(() => {
    // A server-confirmed rejection stays authoritative for this username.
    if (!validUsername || isSubmitting || isUsernameTaken || verification) return;

    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(async () => {
      setAvailability({ username: validUsername, status: "checking" });
      try {
        const response = await fetch(
          `/api/auth/username-availability?username=${encodeURIComponent(validUsername)}`,
          { signal: controller.signal, cache: "no-store" },
        );
        if (!response.ok) throw new Error("Availability check failed");
        const data: { username?: unknown; available?: unknown } = await response.json();
        if (data.username !== validUsername || typeof data.available !== "boolean") {
          throw new Error("Invalid availability response");
        }
        if (active) {
          setAvailability({
            username: validUsername,
            status: data.available ? "available" : "taken",
          });
        }
      } catch {
        if (active && !controller.signal.aborted) {
          setAvailability({ username: validUsername, status: "unavailable" });
        }
      }
    }, 400);

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [validUsername, isSubmitting, isUsernameTaken, verification]);

  const finishSignup = useCallback(async (username: string, password: string) => {
    const result = await signIn("credentials", { username, password, redirect: false });
    if (!result || result.error) {
      setError("Your account was created. Sign in to continue to profile setup.");
      return false;
    }
    router.replace("/onboarding/profile");
    router.refresh();
    return true;
  }, [router]);

  useEffect(() => {
    if (!verification || verificationStopped) return;
    const controller = new AbortController();
    let timer: number;

    async function check() {
      if (!verification || controller.signal.aborted) return;
      if (Date.now() - verification.startedAt > 15 * 60_000) {
        setError("This verification check expired. If you verified your email, restart signup with the same details.");
        setVerificationStopped(true);
        return;
      }
      try {
        const response = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...verification, checkVerification: true }),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 201) {
          if (!(await finishSignup(verification.username, verification.password))) {
            setVerificationStopped(true);
          }
          return;
        }
        if (response.status < 500 && ![202, 429].includes(response.status)) {
          const data = await response.json();
          setError(typeof data.error === "string" ? data.error : "Could not finish signup.");
          setVerificationStopped(true);
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      timer = window.setTimeout(check, 10_000);
    }

    timer = window.setTimeout(check, 2_000);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [verification, verificationStopped, finishSignup]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    const submittedEmail = accountEmailSchema.safeParse(email);
    if (requiresEmail && !submittedEmail.success) { setError("Enter a valid email address."); return; }
    const submittedUsername = usernameSchema.safeParse(username);
    if (!submittedUsername.success) {
      setError(submittedUsername.error.issues[0]?.message ?? "Enter a valid username.");
      return;
    }
    if (isUsernameTaken) {
      setError("Username already taken. Choose another one.");
      return;
    }
    setIsSubmitting(true);

    const normalizedUsername = submittedUsername.data;

    try {
      // [Signup UI → Signup API]
      // The server validates the input, hashes the password,
      // and creates the user in PostgreSQL.
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: normalizedUsername,
          email: requiresEmail ? submittedEmail.data : undefined,
          password,
        }),
      });

      const data = await response.json();

      // [Signup API → Signup UI]
      // Show only the safe error returned by the API.
      if (!response.ok) {
        if (response.status === 409 && data.error === "Username already taken") {
          setAvailability({ username: normalizedUsername, status: "taken" });
          setError("Username already taken. Choose another one.");
        } else {
          setError(typeof data.error === "string" ? data.error : "Unable to create account.");
        }
        return;
      }
      if (response.status === 202) {
        if (submittedEmail.success) setVerification({ username: normalizedUsername, email: submittedEmail.data, password, startedAt: Date.now() });
        setPassword("");
        return;
      }

      await finishSignup(normalizedUsername, password);
    } catch {
      // [Network/Auth.js → Signup UI]
      // Handle unexpected network or authentication failures.
      setError("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  if (verification) {
    return (
      <section className="mx-auto max-w-md px-6 py-20 text-center">
        <h1 className="text-3xl font-bold text-slate-950">Check your email</h1>
        <p className="mt-4 text-slate-600">
          Open the verification link sent to <strong>{verification.email}</strong>.
          Keep this tab open. Profile setup will open here automatically.
        </p>
        {error ? <p role="alert" className="mt-4 text-red-700">{error}</p>
          : <p role="status" className="mt-4 text-teal-700">Waiting for email verification…</p>}
        {verificationStopped && (
          <div className="mt-6 flex justify-center gap-4">
            <Link href="/signin" className="font-semibold text-teal-700">Sign in</Link>
            <button type="button" className="font-semibold text-teal-700" onClick={() => {
              setVerification(null);
              setVerificationStopped(false);
              setError("");
            }}>Restart signup</button>
          </div>
        )}
      </section>
    );
  }

  return (
    // [Signup UI]
    // Explicit background/text classes prevent global styling
    // from making the signup content unreadable.
    <main className="min-h-[calc(100vh-73px)] bg-slate-50 px-6 py-12 text-slate-950">
      <div className="mx-auto flex min-h-[calc(100vh-169px)] max-w-md items-center justify-center">
        <div className="w-full">
          {/* [Signup UI → Header] */}
          <div className="mb-8 text-center">
            <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
              Family Health Vault
            </p>

            <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950">
              Create your account
            </h1>

            <p className="mt-2 text-slate-600">
              Create an account to start managing your family health vault.
            </p>
          </div>

          {/* [Signup UI → Signup API]
              This form submits to the existing signup endpoint. */}
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            {/* [Signup Form → Username] */}
            <label
              htmlFor="username"
              className="block text-sm font-medium text-slate-900"
            >
              Username
            </label>

            <input
              id="username"
              name="username"
              type="text"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                setError("");
              }}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="e.g. mohit.singh"
              maxLength={30}
              aria-describedby="username-help username-status"
              aria-invalid={username.length > 0 && (!parsedUsername.success || isUsernameTaken)}
              required
              disabled={isSubmitting}
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-slate-950 placeholder:text-slate-400 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100 disabled:bg-slate-100"
            />
            <p id="username-help" className="mt-2 text-xs text-slate-500">
              Use 3–30 letters, numbers, underscores, or periods. Start and end with a letter or number; no consecutive periods. Usernames are not case-sensitive.
            </p>
            <p
              id="username-status"
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className={`mt-2 min-h-5 text-sm ${
                username.length > 0 && (!parsedUsername.success || isUsernameTaken)
                  ? "text-red-700"
                  : availabilityStatus === "available"
                    ? "text-teal-700"
                    : "text-slate-600"
              }`}
            >
              {usernameMessage}
            </p>

            {requiresEmail && (
              <>
                <label htmlFor="email" className="mt-5 block text-sm font-medium text-slate-900">Email</label>
                <input id="email" name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} required disabled={isSubmitting}
                  placeholder="you@example.com" className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-slate-950 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100 disabled:bg-slate-100" />
                <p className="mt-2 text-xs text-slate-500">Verify your email before accessing your vault. You can use it to sign in and reset your password.</p>
              </>
            )}

            {/* [Signup Form → Password] */}
            <label
              htmlFor="password"
              className="mt-5 block text-sm font-medium text-slate-900"
            >
              Password
            </label>

            <PasswordInput
              id="password"
              name="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              placeholder="Enter your password"
              minLength={8}
              required
              disabled={isSubmitting}
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-slate-950 placeholder:text-slate-400 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100 disabled:bg-slate-100"
            />

            {/* [Signup API/Auth.js → Error UI] */}
            {error && (
              <p
                role="alert"
                className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700"
              >
                {error}
              </p>
            )}

            {/* [Signup Form → Submit] */}
            <button type="submit"
            disabled={isSubmitting || !validUsername || isUsernameTaken || !email.trim() || !password}
            className="mt-6 w-full rounded-lg bg-slate-950 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50" aria-busy={isSubmitting}>{isSubmitting ? "Creating account..." : "Create account"}</button>

            {/* [Signup → Existing Auth.js Sign-in]
                Existing users can still move to the normal signin flow. */}
            <p className="mt-5 text-center text-sm text-slate-600">
              Already have an account?{" "}
              <Link
                href="/signin"
                className="font-semibold text-teal-700 hover:text-teal-800"
              >
                Sign in
              </Link>
            </p>
          </form>
        </div>
      </div>
    </main>
  );
}
