"use client";

import { PasswordInput } from "@/components/auth/password-input";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { signOut } from "next-auth/react";
import { readRecoveryResponse, RecoveryError, RecoverySuccess, recoveryInputClass } from "@/components/auth/recovery-form-layout";

export default function EmailSigninSettings({ email, configured }: { email: string | null; configured: boolean }) {
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [connected, setConnected] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true); setError(""); setMessage("");
    try {
      const response = await fetch("/api/account/email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: address, currentPassword: password }) });
      const data = await readRecoveryResponse(response);
      if (!response.ok) { setError(data.error ?? "Unable to connect your email."); return; }
      setMessage(data.message ?? "Verify your email, then return to connect it.");
      setPassword("");
      if (response.status === 200) {
        setConnected(true);
        await signOut({ redirect: false }).catch(() => undefined);
      }
    } catch { setError("Unable to reach the server. Please try again."); }
    finally { setPending(false); }
  }
  return <section className="border-t border-slate-200 pt-8" aria-labelledby="email-signin-title">
    <h3 id="email-signin-title" className="text-xl font-semibold">Email and password recovery</h3>
    {email ? <div className="mt-4 space-y-3 text-sm text-slate-600">
      <p className="break-all font-medium text-teal-800">Verified email: {email}</p>
      <p>Sign in with your username or this email and your password. Password-reset links are sent to this address.</p>
      <Link href="/forgot-password" className="inline-flex font-semibold text-teal-700">Request a password reset</Link>
    </div> : connected ? <div className="mt-4 space-y-3"><RecoverySuccess message={message} /><Link href="/signin" className="text-sm font-semibold text-teal-700">Sign in again</Link></div>
      : <div className="mt-4 space-y-4">
        <p className="text-sm leading-6 text-slate-600">Connect a verified email to enable email sign-in and password recovery. Your username, password, and health data stay with this account.</p>
        {!configured ? <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Email sign-in is being set up. You can continue signing in with your username.</p>
          : <form onSubmit={submit} className="space-y-4">
            <div><label htmlFor="connect-email" className="block text-sm font-medium">Email</label><input id="connect-email" type="email" autoComplete="email" autoCapitalize="none" value={address} onChange={(event) => setAddress(event.target.value)} required maxLength={254} disabled={pending} className={recoveryInputClass} /></div>
            <div><label htmlFor="connect-password" className="block text-sm font-medium">Current password</label><PasswordInput id="connect-password" fieldLabel="current password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required disabled={pending} className={recoveryInputClass} /></div>
            <p className="text-xs text-slate-500">After verifying the email, return here and select Connect email again. Connecting signs out existing sessions.</p>
            <button disabled={pending || !address.trim() || !password} aria-busy={pending} className="rounded-lg bg-slate-950 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{pending ? "Connecting…" : "Connect email"}</button>
          </form>}
        <RecoveryError message={error} />{message && <RecoverySuccess message={message} />}
      </div>}
  </section>;
}
