"use client";

import { useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Search } from "lucide-react";
import type { Change } from "../lib/changes";

export function Refresh() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return <button type="button" aria-label="Refresh data" title="Refresh data" className="refresh"
    disabled={pending} onClick={() => start(() => router.refresh())}>
    <RefreshCw size={16} className={pending ? "spin" : ""} />
  </button>;
}

export function Toolbar({ q, filter, kind, options }: {
  q: string; filter: string; kind: "families" | "users"; options: Record<string, string>;
}) {
  return (
    <form className="toolbar" action={`/${kind}`} method="get">
      <div className="lookup">
        <Search size={18} />
        <input defaultValue={q} name="q" type="search" aria-label={`Search ${kind}`} maxLength={100}
          placeholder={kind === "users" ? "Name, username or email" : "Family name or owner"} />
      </div>
      <select defaultValue={filter} name="filter" aria-label={`Filter ${kind}`}
        onChange={event => event.currentTarget.form?.requestSubmit()}>
        <option value="">All {kind}</option>
        {Object.entries(options).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <button type="submit" className="solid">Search</button>
      {(q || filter) && <a href={`/${kind}`}>Clear</a>}
    </form>
  );
}

export function ChangeButton({ change, label, description, danger = false }: {
  change: Change; label: string; description: string; danger?: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, start] = useTransition();
  const busy = saving || refreshing;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const data = change.action === "rename" ? { ...change, name: form.get("name") } : change;
    setError("");
    setSaving(true);
    try {
      const result = await fetch("/api/manage", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      });
      if (result.status === 401) return window.location.replace("/signin");
      if (!result.ok) return setError((await result.json()).error || "Please try again.");
      dialog.current?.close();
      start(() => router.refresh());
    } catch {
      setError("Unable to confirm the change. Refresh and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button className={danger ? "outline warning" : "outline"} disabled={busy} type="button"
        onClick={() => { setError(""); dialog.current?.showModal(); }}>
        {busy ? "Updating…" : label}
      </button>
      <dialog aria-labelledby={title} ref={dialog} onCancel={e => { if (saving) e.preventDefault(); }}>
        <h2 id={title}>{label}</h2>
        <p>{description}</p>
        <form onSubmit={submit}>
          {change.action === "rename" && <label>Family name
            <input key={change.name} name="name" defaultValue={change.name} maxLength={100} required />
          </label>}
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button type="button" className="outline" disabled={saving} onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className={danger ? "solid warning" : "solid"} disabled={saving}>
              {saving ? "Saving…" : change.action === "rename" ? "Save name" : label}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
