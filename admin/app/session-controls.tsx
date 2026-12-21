"use client";

import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";

export function SessionControls({ expiresAt }: { expiresAt: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    const timeout = window.setTimeout(() => window.location.replace("/signin"), expiresAt - Date.now());
    function checkPage(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", checkPage);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("pageshow", checkPage);
    };
  }, [expiresAt]);

  async function signOut() {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch("/api/session", { method: "DELETE" });
      if (response.ok) {
        window.location.replace("/signin");
        return;
      }
    } catch { /* The session may still be active. */ }
    setBusy(false);
    setError(true);
  }

  return (
    <>
      {error && <p role="alert">Could not sign out. Please try again.</p>}
      <button className="sign-out" disabled={busy} aria-busy={busy} onClick={signOut}>
        <LogOut size={18} aria-hidden /> {busy ? "Signing out…" : "Sign out"}
      </button>
    </>
  );
}
