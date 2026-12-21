"use client";

import { useRef, useState, type FormEvent } from "react";
import { CircleHelp, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, X } from "lucide-react";

export function SignInForm() {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sendingReset, setSendingReset] = useState(false);
  const [resetMessage, setResetMessage] = useState("");
  const help = useRef<HTMLDialogElement>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: data.get("email"), password: data.get("password") }),
      });
      if (response.ok) {
        window.location.replace("/");
        return;
      }
      setError((await response.json()).error);
    } catch {
      setError("Could not connect. Check your connection and try again.");
    }
    setBusy(false);
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sendingReset) return;
    const data = new FormData(event.currentTarget);
    setSendingReset(true);
    setResetMessage("");
    try {
      const response = await fetch("/api/session/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: data.get("email") }),
      });
      const result = await response.json();
      setResetMessage(result.message ?? result.error);
    } catch {
      setResetMessage("Could not connect. Try again.");
    } finally {
      setSendingReset(false);
    }
  }

  return (
    <>
      <form onSubmit={submit} method="post">
        <label htmlFor="email">Email address</label>
        <div className="field">
          <Mail size={19} aria-hidden />
          <input id="email" name="email" type="email" placeholder="you@example.com"
            autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254}
            required readOnly={busy} />
        </div>
        <label htmlFor="password">Password</label>
        <div className="field">
          <LockKeyhole size={19} aria-hidden />
          <input id="password" name="password" type={visible ? "text" : "password"}
            placeholder="Enter your password" autoComplete="current-password" maxLength={4096}
            required readOnly={busy} />
          <button type="button" className="icon" onClick={() => setVisible(!visible)}
            aria-label={visible ? "Hide password" : "Show password"}>
            {visible ? <EyeOff size={19} /> : <Eye size={19} />}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <button className="primary" type="submit" disabled={busy} aria-busy={busy}>
          {busy && <LoaderCircle className="spin" size={18} aria-hidden />}
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <button type="button" className="help" onClick={() => help.current?.showModal()}>
        <CircleHelp size={16} aria-hidden /> Forgot your password?
      </button>
      <dialog ref={help} aria-labelledby="help-title">
        <button className="icon close" type="button" aria-label="Close" onClick={() => help.current?.close()}>
          <X size={20} />
        </button>
        <h2 id="help-title">Reset admin password</h2>
        <p>Super admins can request an email link. Staff admins can ask their super admin for a new password.</p>
        <form onSubmit={resetPassword} method="post">
          <label htmlFor="reset-email">Admin email address</label>
          <div className="field">
            <Mail size={19} aria-hidden />
            <input id="reset-email" name="email" type="email" autoComplete="email"
              maxLength={254} required readOnly={sendingReset} />
          </div>
          {resetMessage && <p role="status">{resetMessage}</p>}
          <button className="primary" type="submit" disabled={sendingReset}>
            {sendingReset ? "Sending…" : "Send reset link"}
          </button>
        </form>
      </dialog>
    </>
  );
}
