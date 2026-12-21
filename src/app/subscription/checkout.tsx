"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { Plan } from "@/generated/prisma/client";

export function Checkout({ familyId, version, plan }: { familyId: string; version: number; plan: Plan }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState("");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function confirm(failed = false) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/subscription", { method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ failed, familyId, version, planId: plan.id, revision: plan.revision }),
      });
      if (res.ok && !failed) {
        router.replace("/billing?familyId=" + familyId);
        router.refresh();
        return;
      }
      if (res.ok) setMessage("Simulated payment failed. Your plan is unchanged.");
      else if (res.status === 401) return window.location.replace("/signin");
      else setMessage((await res.json()).error);
    } catch { setMessage("Refresh to check your plan before trying again."); }
    setBusy(false);
  }
  return <>
    <button className="rounded-xl bg-teal-700 p-3 text-sm font-semibold text-white hover:bg-teal-800"
      onClick={() => { setMessage(""); ref.current?.showModal(); }}>Choose {plan.name}</button>
    <dialog ref={ref} aria-label="Confirm plan" className="m-auto w-[min(92vw,420px)] rounded-2xl p-6 text-slate-900 backdrop:bg-slate-950/50"
      onCancel={event => { if (busy) event.preventDefault(); }}>
      <h2 className="text-xl font-semibold">{plan.price ? "Razorpay simulator" : "Confirm plan change"}</h2>
      <p className="mt-5 font-medium">{plan.name} · ₹{plan.price}/month</p>
      <p className="my-3 text-sm text-slate-600">This changes the whole family’s plan immediately. Any remaining paid time is replaced and auto-renewal turns off. No money will be charged.</p>
      {message && <p role="alert" className="my-3 text-sm text-red-800">{message}</p>}
      <button className="w-full rounded-lg bg-blue-700 p-3 font-medium text-white" disabled={busy} onClick={() => confirm()}>
        {busy ? "Updating…" : plan.price ? "Simulate payment of ₹" + plan.price : "Confirm switch"}
      </button>
      <div className="mt-4 flex justify-between text-sm font-medium">
        <button disabled={busy} onClick={() => ref.current?.close()}>Cancel</button>
        {!!plan.price && <button disabled={busy} onClick={() => confirm(true)}>Simulate failure</button>}
      </div>
    </dialog>
  </>;
}
