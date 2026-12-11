"use client";

import { PasswordInput } from "@/components/auth/password-input";

import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import { z } from "zod";
import { readRecoveryResponse, RecoveryError, recoveryInputClass, RecoverySuccess } from "@/components/auth/recovery-form-layout";
import { passwordSchema } from "@/lib/validation/password";

type RecoveryEmailSettings = {
  recoveryEmail: string | null;
  verifiedAt: string | null;
  pendingEmail: string | null;
  configured: boolean;
};

const emailSchema = z.email().max(254);

async function getRecoverySettings(signal?: AbortSignal): Promise<RecoveryEmailSettings> {
  const response = await fetch("/api/account/recovery-email", { cache: "no-store", signal });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) throw new Error("Your session has ended. Sign in again to manage your recovery email.");
    throw new Error("Unable to load your recovery email settings. Please try again.");
  }
  const isNullableString = (value: unknown) => value === null || typeof value === "string";
  if (!data || typeof data !== "object" || !("configured" in data) || typeof data.configured !== "boolean"
    || !("recoveryEmail" in data) || !isNullableString(data.recoveryEmail)
    || !("verifiedAt" in data) || !isNullableString(data.verifiedAt)
    || !("pendingEmail" in data) || !isNullableString(data.pendingEmail)) {
    throw new Error("Unable to load your recovery email settings. Please try again.");
  }
  return data as RecoveryEmailSettings;
}

export default function RecoveryEmailSettings() {
  const [settings, setSettings] = useState<RecoveryEmailSettings | null>(null);
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getRecoverySettings(controller.signal).then((data) => {
      if (!controller.signal.aborted) setSettings(data);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load recovery settings.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, []);

  async function reload() {
    setLoading(true);
    setError("");
    try {
      setSettings(await getRecoverySettings());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load recovery settings.");
    } finally {
      setLoading(false);
    }
  }

  async function update(action: "save" | "remove") {
    if (pending || !settings || (action === "save" && !settings.configured)) return;
    setError("");
    setMessage("");
    const password = passwordSchema(1).safeParse(currentPassword);
    if (!password.success) {
      setError(password.error.issues[0]?.message ?? "Enter your current password.");
      return;
    }
    const parsedEmail = emailSchema.safeParse(email.trim().toLowerCase());
    if (action === "save" && !parsedEmail.success) {
      setError("Enter a valid recovery email address.");
      return;
    }
    setPending(action);
    try {
      const response = await fetch("/api/account/recovery-email", {
        method: action === "save" ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "save"
          ? { email: parsedEmail.success ? parsedEmail.data : "", currentPassword: password.data }
          : { currentPassword: password.data }),
      });
      const data = await readRecoveryResponse(response);
      if (!response.ok) {
        setError(response.status === 401
          ? "Your session has ended. Sign in again to manage your recovery email."
          : data.error ?? "Unable to update your recovery email right now. Please try again.");
        return;
      }
      setCurrentPassword("");
      setEmail("");
      if (action === "remove") {
        setSettings(null);
        setRemoved(true);
        setMessage("Recovery email removed. Your sessions have been signed out. Sign in again.");
        // Removal already revoked the server session, so do not refetch private settings.
        await signOut({ redirect: false }).catch(() => undefined);
        return;
      }
      setMessage(data.message ?? "Verification requested. Open the link in your email and confirm it before using this address for recovery.");
      try {
        setSettings(await getRecoverySettings());
      } catch {
        setError("Your change was saved, but the status could not be refreshed. Reload the settings below.");
      }
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setPending(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void update("save");
  }

  const verified = settings?.recoveryEmail && settings.verifiedAt;
  const canRemove = Boolean(settings?.recoveryEmail || settings?.pendingEmail);
  const disabled = pending !== null || loading;

  return (
    <section aria-labelledby="recovery-email-heading" className="border-t border-slate-200 pt-8">
      <h3 id="recovery-email-heading" className="text-xl font-semibold text-slate-950">Recovery email</h3>
      <p className="mt-2 text-sm leading-6 text-slate-600">Add and verify an email so you can reset a forgotten password. It is used only for recovery; keep signing in with your username.</p>

      <div className="mt-5 space-y-4">
        {loading && <p role="status" className="text-sm text-slate-600">Loading recovery settings…</p>}
        {settings && (
          <>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
              {verified ? (
                <><p className="font-medium text-teal-800">Verified recovery email</p><p className="mt-1 break-all text-slate-800">{settings.recoveryEmail}</p></>
              ) : <p className="text-slate-700">No verified recovery email. Password recovery is unavailable until you verify one.</p>}
              {settings.pendingEmail && (
                <div className="mt-3 border-t border-slate-200 pt-3">
                  <p className="font-medium text-amber-800">Waiting for verification</p>
                  <p className="mt-1 break-all text-slate-800">{settings.pendingEmail}</p>
                  <p className="mt-1 text-slate-600">Open the verification email and confirm the link. {verified ? "Your current verified email stays active until the new one is verified." : "This address cannot be used for recovery yet."}</p>
                </div>
              )}
            </div>

            {!settings.configured && <p role="status" className="rounded-lg bg-amber-50 px-3 py-3 text-sm text-amber-800">Recovery email is temporarily unavailable. You can manage it here when email delivery is ready.</p>}

            <form onSubmit={submit} className="space-y-4">
              {settings.configured && (
                <div>
                  <label htmlFor="recovery-email" className="block text-sm font-medium text-slate-900">{verified ? "New recovery email" : "Recovery email address"}</label>
                  <input id="recovery-email" name="recoveryEmail" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} placeholder="you@example.com" required disabled={disabled} className={recoveryInputClass} />
                </div>
              )}
              {(settings.configured || canRemove) && (
                <div>
                  <label htmlFor="recovery-current-password" className="block text-sm font-medium text-slate-900">Current password</label>
                  <PasswordInput id="recovery-current-password" name="currentPassword" fieldLabel="current password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" required disabled={disabled} className={recoveryInputClass} />
                  <p className="mt-2 text-xs text-slate-500">Enter your password to confirm changes to your recovery email.</p>
                </div>
              )}
              <div className="flex flex-wrap gap-3">
                {settings.configured && <button type="submit" disabled={disabled || !email.trim() || !currentPassword} aria-busy={pending === "save"} className="rounded-lg bg-slate-950 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50">{pending === "save" ? "Requesting verification…" : "Send verification email"}</button>}
                {canRemove && <button type="button" onClick={() => void update("remove")} disabled={disabled || !currentPassword} aria-busy={pending === "remove"} className="rounded-lg border border-red-200 px-4 py-3 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50">{pending === "remove" ? "Removing…" : verified ? "Remove recovery email" : "Cancel pending verification"}</button>}
              </div>
            </form>
          </>
        )}
        <RecoveryError message={error} />
        {message && <RecoverySuccess message={message} />}
        {removed && <Link href="/signin" className="inline-flex text-sm font-semibold text-teal-700 hover:text-teal-800">Sign in again</Link>}
        {error && <div className="flex flex-wrap gap-4 text-sm font-semibold"><button type="button" onClick={() => void reload()} disabled={disabled} className="text-teal-700 hover:text-teal-800 disabled:opacity-50">Reload recovery settings</button><Link href="/signin" className="text-teal-700 hover:text-teal-800">Sign in again</Link></div>}
      </div>
    </section>
  );
}
