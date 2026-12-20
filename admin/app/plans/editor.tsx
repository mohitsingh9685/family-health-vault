"use client";

import { useRef, useState, type FormEvent } from "react";
import type { Plan } from "@/generated/prisma/client";

function PlanDialog({ label, title, children, payload }: {
  label: string; title: string; children: React.ReactNode; payload: (form: FormData) => object;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/plans", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload(new FormData(e.currentTarget))) });
      if (res.ok) return window.location.reload();
      if (res.status === 401) return window.location.replace("/signin");
      setError((await res.json()).error);
    } catch { setError("Refresh and try again."); }
    setBusy(false);
  }
  return <>
    <button className="solid" onClick={() => { setError(""); dialog.current?.showModal(); }}>{label}</button>
    <dialog className="plan-dialog" ref={dialog} aria-label={title}>
      <h2>{title}</h2>
      <form onSubmit={save}>
        {children}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button type="button" disabled={busy} className="outline" onClick={() => dialog.current?.close()}>Cancel</button>
          <button disabled={busy} className="solid">{busy ? "Saving…" : "Save plan"}</button>
        </div>
      </form>
    </dialog>
  </>;
}

export function Editor({ plan }: { plan?: Plan }) {
  const free = plan?.id === "free";
  return <PlanDialog label={plan ? "Edit plan" : "Create plan"} title={plan ? "Edit " + plan.name : "Create plan"}
    payload={form => ({
      ...(plan ? { action: "edit", id: plan.id, revision: plan.revision } : { action: "create" }),
      name: form.get("name"), price: Number(form.get("price")), members: Number(form.get("members")),
      storageMB: Number(form.get("storageMB")), active: free || form.has("active"),
      insights: form.has("insights"), exportIndex: form.has("exportIndex"),
    })}>
    <label>Name<input required name="name" maxLength={40} defaultValue={plan?.name} /></label>
    <label>Monthly price (₹)<input required name="price" type="number" min="0" readOnly={free} defaultValue={plan?.price ?? 0} /></label>
    <label>Member limit<input name="members" type="number" min="1" required defaultValue={plan?.members} /></label>
    <label>Storage (MB)<input name="storageMB" type="number" min="1" required defaultValue={plan?.storageMB} /></label>
    <label><input name="insights" type="checkbox" defaultChecked={plan?.insights} />Storage insights</label>
    <label><input name="exportIndex" type="checkbox" defaultChecked={plan?.exportIndex} />Report index CSV</label>
    {!free && <label><input name="active" type="checkbox" defaultChecked={plan?.active ?? true} />Available for new subscriptions</label>}
    {plan && <p>Lower limits block additional usage. Existing members and files stay in place.</p>}
  </PlanDialog>;
}

export function Assign({ familyId, version, options }: {
  familyId: string; version: number; options: Plan[];
}) {
  if (!options.length) return null;
  return <PlanDialog label="Change plan" title="Change family plan" payload={form => {
    const plan = options.find(p => p.id === form.get("plan"))!;
    return { action: "assign", familyId, version, planId: plan.id, revision: plan.revision };
  }}>
    <p>Apply immediately without charging the family. This replaces any paid period and turns off auto-renewal.</p>
    <label>New plan <select name="plan">{options.map(p =>
      <option key={p.id} value={p.id}>{p.name} · ₹{p.price}/month</option>)}</select></label>
  </PlanDialog>;
}
