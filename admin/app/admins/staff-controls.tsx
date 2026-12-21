"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { permissions } from "../../lib/permissions";

function useStaffAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  async function submit(payload: Record<string, unknown>, message: string) {
    if (busy) return false;
    setBusy(true);
    setFeedback("");
    try {
      const response = await fetch("/api/admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        setFeedback(body?.error ?? "Could not save. Check your admin session and try again.");
        return false;
      }
      setFeedback(message);
      router.refresh();
      return true;
    } catch {
      setFeedback("Could not connect. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { submit, busy, feedback };
}

function PermissionFields({ granted = [] }: { granted?: string[] }) {
  return <fieldset>
    <legend>Permissions</legend>
    {Object.entries(permissions).map(([key, label]) => (
      <label key={key}><input type="checkbox" name="permission" value={key} defaultChecked={granted.includes(key)} />{label}</label>
    ))}
  </fieldset>;
}

export function CreateAdmin() {
  const { submit, busy, feedback } = useStaffAction();
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (await submit({
      action: "create", email: data.get("email"),
      password: data.get("password"), permissions: data.getAll("permission"),
    }, "Staff admin created.")) form.reset();
  }
  return <form onSubmit={create} className="staff-form">
    <label>Email<input name="email" type="email" required maxLength={254} /></label>
    <label>Initial password<input name="password" type="password" required minLength={12} maxLength={72} autoComplete="new-password" /></label>
    <PermissionFields />
    <button type="submit" disabled={busy}>Create admin</button>
    {feedback && <p role="status">{feedback}</p>}
  </form>;
}

type Staff = { firebaseUid: string; email: string; permissions: string[]; active: boolean };

export function StaffAdminControls({ staff }: { staff: Staff }) {
  const { submit, busy, feedback } = useStaffAction();
  const uid = staff.firebaseUid;
  async function savePermissions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await submit({ action: "permissions", uid, permissions: data.getAll("permission") }, "Permissions saved.");
  }
  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (await submit({ action: "password", uid, password: data.get("password") }, "Password updated and sessions signed out.")) form.reset();
  }
  return <details className="staff-record">
    <summary><strong>{staff.email}</strong> <span>{staff.active ? "Active" : "Disabled"}</span></summary>
    <form className="staff-form" onSubmit={savePermissions}>
      <PermissionFields key={staff.permissions.join(",")} granted={staff.permissions} />
      <button type="submit" disabled={busy}>Save permissions</button>
    </form>
    <form className="staff-form" onSubmit={changePassword}>
      <label>New password<input name="password" type="password" required minLength={12} maxLength={72} autoComplete="new-password" /></label>
      <button type="submit" disabled={busy}>Change password</button>
    </form>
    <button type="button" disabled={busy} onClick={() => submit({
      action: "status", uid, active: !staff.active,
    }, staff.active ? "Staff access disabled." : "Staff access enabled.")}>{staff.active ? "Disable access" : "Enable access"}</button>
    {feedback && <p role="status">{feedback}</p>}
  </details>;
}
