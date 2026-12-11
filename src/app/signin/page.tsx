"use client";

import { PasswordInput } from "@/components/auth/password-input";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { identifierSchema } from "@/lib/validation/identity";

export default function SigninPage() {
  const router = useRouter();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    const parsedUsername = identifierSchema.safeParse(username);
    if (!parsedUsername.success) {
      setError("Enter a valid username or email.");
      return;
    }
    setIsSubmitting(true);

    try {
      // [Signin UI → Auth.js]
      // Authentication is handled by the Credentials provider
      // configured in src/auth.ts.
      const result = await signIn("credentials", {
        username: parsedUsername.data,
        password,
        redirect: false,
      });

      if (!result || result.error) {
        setError(
          result?.error === "CredentialsSignin" && result.code === "rate_limited"
            ? "Too many sign-in attempts. Please wait up to 15 minutes and try again."
            : result?.code === "provider_unavailable"
              ? "Email sign-in is temporarily unavailable. Please try again later."
            : result?.error === "CredentialsSignin"
              ? "Invalid username, email, or password."
              : "Unable to sign in right now. Please try again.",
        );
        return;
      }

      // [Signin → Profile Status API]
      // The server checks the authenticated user's profile.
      const response = await fetch("/api/profile/status");

      if (!response.ok) {
        setError("Unable to check your profile.");
        return;
      }

      const data = await response.json();

      // [Profile exists → Dashboard]
      if (data.complete) {
        router.push("/home");
        return;
      }

      // [Profile missing → Onboarding]
      router.push("/onboarding/profile");
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-12 text-slate-950">
      <div className="w-full max-w-md">

        {/* [Signin UI → Application Identity] */}
        <div className="mb-8 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">
            Family Health Vault
          </p>

          <h1 className="mt-2 text-3xl font-bold tracking-tight">
            Welcome back
          </h1>

          <p className="mt-2 text-slate-600">
            Sign in to access your family health vault.
          </p>
        </div>

        {/* [Signin UI → Auth.js] */}
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <label
            htmlFor="username"
            className="block text-sm font-medium text-slate-900"
          >
            Username or email
          </label>

          <input
            id="username"
            name="username"
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Enter your username or email"
            maxLength={254}
            required
            disabled={isSubmitting}
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-slate-950 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100 disabled:bg-slate-100"
          />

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
            autoComplete="current-password"
            placeholder="Enter your password"
            required
            disabled={isSubmitting}
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-slate-950 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100 disabled:bg-slate-100"
          />

          <p className="mt-3 text-right text-sm">
            <Link href="/forgot-password" className="font-semibold text-teal-700 hover:text-teal-800">Forgot password?</Link>
          </p>

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700"
            >
              {error}
            </p>
          )}

          <button type="submit"
          disabled={isSubmitting || !username.trim() || !password}
          className="mt-6 w-full rounded-lg bg-slate-950 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50" aria-busy={isSubmitting}>{isSubmitting ? "Signing in..." : "Sign in"}</button>

          <p className="mt-5 text-center text-sm text-slate-600">
            Don&apos;t have an account?{" "}
            <Link
              href="/signup"
              className="font-semibold text-teal-700 hover:text-teal-800"
            >
              Create account
            </Link>
          </p>
        </form>
      </div>
    </main>
  );
}
