"use client";

import { type FormEvent, useState } from "react";
import RecoveryFormLayout, { readRecoveryResponse, recoveryButtonClass, RecoveryError, recoveryInputClass, RecoverySuccess } from "@/components/auth/recovery-form-layout";
import { identifierSchema } from "@/lib/validation/identity";

export default function ForgotPasswordPage() {
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError("");
    const parsed = identifierSchema.safeParse(username);
    if (!parsed.success) {
      setError("Enter a valid username or email.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: parsed.data }),
      });
      const data = await readRecoveryResponse(response);
      if (!response.ok) {
        setError(data.error ?? "Unable to request a reset link right now. Please try again.");
        return;
      }
      setSent(true);
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <RecoveryFormLayout title="Forgot your password?" description="Request a password reset link using your username or email.">
      {sent ? (
        <div className="space-y-4">
          <RecoverySuccess message="If this account has email recovery, a password reset link will arrive shortly. Check your inbox and spam folder." />
          <button type="button" onClick={() => setSent(false)} className="text-sm font-semibold text-teal-700 hover:text-teal-800">Try another username or email</button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5">
          <div>
            <label htmlFor="recovery-username" className="block text-sm font-medium">Username or email</label>
            <input id="recovery-username" name="username" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} required disabled={pending} className={recoveryInputClass} />
          </div>
          <p className="text-sm leading-6 text-slate-600">Use the email connected to your account. If you registered before email sign-in was added, connect an email in Settings → Security while you can still sign in.</p>
          <RecoveryError message={error} />
          <button type="submit" disabled={pending || !username.trim()} aria-busy={pending} className={recoveryButtonClass}>{pending ? "Requesting link…" : "Send reset link"}</button>
        </form>
      )}
    </RecoveryFormLayout>
  );
}
