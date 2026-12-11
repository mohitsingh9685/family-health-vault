"use client";

import { PasswordInput } from "@/components/auth/password-input";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { signOut } from "next-auth/react";
import RecoveryFormLayout, { readRecoveryResponse, recoveryButtonClass, RecoveryError, recoveryInputClass, RecoverySuccess } from "@/components/auth/recovery-form-layout";
import { useRecoveryToken } from "@/components/auth/use-recovery-token";
import { passwordSchema } from "@/lib/validation/password";

export default function ResetPasswordPage() {
  const token = useRecoveryToken();
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [success, setSuccess] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || pending || invalid) return;
    setError("");
    const parsed = passwordSchema(8).safeParse(newPassword);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Choose a valid password.");
      return;
    }
    if (newPassword !== confirmation) {
      setError("The passwords do not match.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword: parsed.data }),
      });
      const data = await readRecoveryResponse(response);
      if (!response.ok) {
        setError(data.error ?? "Unable to reset your password right now. Please try again.");
        if (response.status === 400) setInvalid(true);
        return;
      }
      setNewPassword("");
      setConfirmation("");
      setSuccess(true);
      // The server already revoked sessions; clearing the local cookie is best effort.
      await signOut({ redirect: false }).catch(() => undefined);
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <RecoveryFormLayout title="Reset your password" description="Choose a new password for your vault.">
      {token === undefined ? <p role="status" className="text-sm text-slate-600">Reading your reset link…</p>
        : success ? <RecoverySuccess message="Your password has been changed and previous sessions have been signed out. Sign in with your username and new password." />
          : !token || invalid ? (
            <div className="space-y-4">
              <RecoveryError message={error || "This reset link is missing or invalid. Open the complete link from your email or request a new one."} />
              <p className="text-sm text-slate-600">Reset links expire and can only be used once.</p>
              <Link href="/forgot-password" className="inline-flex text-sm font-semibold text-teal-700 hover:text-teal-800">Request a new reset link</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-5">
              <div>
                <label htmlFor="new-password" className="block text-sm font-medium">New password</label>
                <PasswordInput id="new-password" name="newPassword" fieldLabel="new password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" minLength={8} maxLength={72} aria-describedby="password-help" required disabled={pending} className={recoveryInputClass} />
                <p id="password-help" className="mt-2 text-xs text-slate-500">Use at least 8 characters. The limit is 72 bytes; some characters use more than one byte.</p>
              </div>
              <div>
                <label htmlFor="confirm-password" className="block text-sm font-medium">Confirm new password</label>
                <PasswordInput id="confirm-password" name="confirmation" fieldLabel="password confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password" minLength={8} maxLength={72} required disabled={pending} className={recoveryInputClass} />
              </div>
              <p className="text-sm text-slate-600">Changing your password signs out your account on all devices.</p>
              <RecoveryError message={error} />
              <button type="submit" disabled={pending || !newPassword || !confirmation} aria-busy={pending} className={recoveryButtonClass}>{pending ? "Resetting password…" : "Reset password"}</button>
            </form>
          )}
    </RecoveryFormLayout>
  );
}
