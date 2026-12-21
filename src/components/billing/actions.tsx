"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export function PrintInvoice() {
  return <button onClick={() => window.print()}>Print / Save PDF</button>;
}

export function Actions({ familyId, version, revision, price, active, automatic }: {
  familyId: string; version: number; revision: number; price: string; active: boolean; automatic: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(action: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await fetch("/api/billing", { method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ familyId, version, revision, action }),
      });
      if (result.ok && action === "fail") {
        setError("Simulated payment failed. Your paid period is unchanged.");
        setBusy(false);
        router.refresh();
        return;
      }
      if (result.ok) {
        dialog.current?.close();
        setBusy(false);
        router.replace("/billing?familyId=" + familyId);
        router.refresh();
        return;
      }
      setError((await result.json()).error);
    } catch { setError("Refresh to check billing before trying again."); }
    setBusy(false);
  }
  return <>
    <div className="bill-actions">
      <button disabled={busy} onClick={() => { setError(""); dialog.current?.showModal(); }}>Renew for {price}</button>
      {(active || automatic) && <button className="secondary" disabled={busy}
        onClick={() => submit(automatic ? "disable" : "enable")}>Turn {automatic ? "off" : "on"} auto-renewal</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    <dialog ref={dialog} aria-label="Razorpay simulator" onCancel={e => { if (busy) e.preventDefault(); }}>
      <h2>Razorpay simulator</h2>
      <p>Add one month {active ? "after the current paid period" : "starting today"}. No money will be charged.</p>
      {error && <p role="alert">{error}</p>}
      <div className="bill-actions">
        <button disabled={busy} onClick={() => submit("renew")}>Simulate payment of {price}</button>
        <button className="secondary" disabled={busy} onClick={() => submit("fail")}>Simulate failure</button>
        <button className="secondary" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
      </div>
    </dialog>
  </>;
}
