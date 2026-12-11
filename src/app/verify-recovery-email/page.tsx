"use client";

import Link from "next/link";
import { useState } from "react";
import { signOut } from "next-auth/react";
import RecoveryFormLayout, { readRecoveryResponse, recoveryButtonClass, RecoveryError, RecoverySuccess } from "@/components/auth/recovery-form-layout";
import { useRecoveryToken } from "@/components/auth/use-recovery-token";

export default function VerifyRecoveryEmailPage() {
  const token = useRecoveryToken();
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [success, setSuccess] = useState(false);
  const [pending, setPending] = useState(false);

  async function verify() {
    if (!token || pending || invalid) return;
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/auth/verify-recovery-email", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await readRecoveryResponse(response);
      if (!response.ok) {
        setError(data.error ?? "Unable to verify your recovery email right now. Please try again.");
        if (response.status === 400) setInvalid(true);
        return;
      }
      setSuccess(true);
      await signOut({ redirect: false }).catch(() => undefined);
    } catch {
      setError("Unable to reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <RecoveryFormLayout title="Verify recovery email" description="Confirm this email so it can help you reset a forgotten password.">
      {token === undefined ? <p role="status" className="text-sm text-slate-600">Reading your verification link…</p>
        : success ? <RecoverySuccess message="Your recovery email is verified. Previous sessions have been signed out. Sign in again with your username and password." />
          : !token || invalid ? (
            <div className="space-y-4">
              <RecoveryError message={error || "This verification link is missing or invalid. Open the complete link from your email or request another verification."} />
              <p className="text-sm text-slate-600">Verification links expire and can only be used once. You can request another from Security settings after signing in.</p>
              <Link href="/settings?section=security" className="inline-flex text-sm font-semibold text-teal-700 hover:text-teal-800">Go to Security settings</Link>
            </div>
          ) : (
            <div className="space-y-5">
              <p className="text-sm leading-6 text-slate-600">If you requested this change, select Verify recovery email. This will sign out existing sessions. Your username remains your sign-in name.</p>
              <RecoveryError message={error} />
              <button type="button" onClick={verify} disabled={pending} aria-busy={pending} className={recoveryButtonClass}>{pending ? "Verifying…" : "Verify recovery email"}</button>
            </div>
          )}
    </RecoveryFormLayout>
  );
}
