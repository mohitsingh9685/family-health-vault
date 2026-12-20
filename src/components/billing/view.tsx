import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { simulationEnabled } from "@/lib/billing";
import { Actions, PrintInvoice } from "./actions";
import "./billing.css";

export type Query = { familyId?: string; invoice?: string; page?: string };
const money = (n: number) => "₹" + n.toLocaleString("en-IN");
const date = (d: Date) => d.toLocaleString("en-IN", {
  timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
}) + " IST";

export async function Billing({ query, admin = false }: { query: Query; admin?: boolean }) {
  const { familyId, invoice } = query;
  if ((!admin && !familyId) || (familyId !== undefined && (!familyId || typeof familyId !== "string"))) notFound();
  const scope = familyId ? { familyId } : {};
  const path = familyId ? "/billing?familyId=" + encodeURIComponent(familyId) : "/billing";
  if (invoice) {
    if (typeof invoice !== "string") notFound();
    const item = await prisma.payment.findFirst({ where: { ...scope, id: invoice, paid: true } });
    if (!item) notFound();
    return <div className="bill">
      <div className="bill-line"><a href={path}>← Payment history</a><PrintInvoice /></div>
      <article className="bill-card receipt">
        <small>Family Health Vault · Razorpay simulator</small>
        <div className="bill-line"><h2>Invoice</h2><strong>Paid · Simulation</strong></div>
        <p>INV-{item.id}</p>
        <hr />
        <div className="bill-line"><strong>{item.familyName}</strong><span>{date(item.createdAt)}</span></div>
        <p>{item.planName} · {item.kind} · {item.source}</p>
        <p>{date(item.periodStart)} – {date(item.periodEnd)}</p>
        <hr />
        <div className="bill-line"><strong>Total (INR)</strong><h2>{money(item.amount)}</h2></div>
        <p>Payment ID {item.id}</p>
        <small>Demo invoice only. No money collected.</small>
      </article>
    </div>;
  }
  const page = Math.min(100000, Math.max(1, Math.trunc(Number(query.page)) || 1));
  const [family, payments, paid, failures] = await Promise.all([
    familyId ? prisma.family.findUnique({ where: { id: familyId }, include: { plan: true } }) : null,
    prisma.payment.findMany({ where: scope, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 16, skip: (page - 1) * 15 }),
    prisma.payment.aggregate({ where: { ...scope, paid: true }, _count: true, _sum: { amount: true } }),
    prisma.payment.count({ where: { ...scope, paid: false } }),
  ]);
  if (familyId && !family) notFound();
  return <div className="bill">
    <div className="bill-line">
      <span>Razorpay simulator · No real charges</span>
      {admin ? family ? <a href="/billing">All families</a> : <a href="/families">Choose a family →</a>
        : <a href={"/subscription?familyId=" + familyId}>Compare plans →</a>}
    </div>
    {admin && !family && <Schedule />}
    {family && <section className="bill-card bill-plan">
      <small>{family.name}</small>
      <div className="bill-line"><h2>{family.plan.name}</h2><strong>{money(family.plan.price)} / month</strong></div>
      <p>{family.renewAt ? (family.autoRenew ? "Renews " : "Expires ") + date(family.renewAt)
        : family.plan.price ? "No billing schedule. Renew to start a monthly period." : "No renewal needed."}</p>
      {!!family.plan.price && simulationEnabled() && <>
        <p>Auto-renewal is {family.autoRenew ? "on" : "off"}. Renewal uses the current plan price. Without renewal, paid periods end on Free.</p>
        <Actions familyId={family.id} revision={family.plan.revision} price={money(family.plan.price)}
          version={family.planVersion} active={!!family.renewAt && family.renewAt > new Date()} automatic={family.autoRenew} />
      </>}
    </section>}
    <section className="bill-card">
      <h2>Payment history</h2>
      <p>{money(paid._sum.amount ?? 0)} simulated total · {paid._count} paid · {failures} failed</p>
      {!payments.length && <p>No payments on this page.</p>}
      {payments.slice(0, 15).map(item => <div className="bill-line bill-payment" key={item.id}>
        <div>{admin && <a href={"/billing?familyId=" + item.familyId}>{item.familyName} · </a>}
          <strong>{item.planName}</strong><small>{date(item.createdAt)} · {item.kind} · {item.source}</small></div>
        <div className="bill-line"><strong>{money(item.amount)}</strong>
          {item.paid ? <a href={"/billing?familyId=" + item.familyId + "&invoice=" + item.id}>Paid · Invoice →</a>
            : <strong className="bill-failed">Failed</strong>}</div>
      </div>)}
      <div className="bill-actions">{[page - 1, page + 1].map(n => n > 0 && (n < page || payments.length > 15) &&
        <a key={n} href={path + (family ? "&" : "?") + "page=" + n}>{n < page ? "← Previous" : "Next →"}</a>)}</div>
    </section>
  </div>;
}

async function Schedule() {
  const families = await prisma.family.findMany({
    where: { renewAt: { not: null } }, orderBy: { renewAt: "asc" }, take: 5,
    select: { id: true, name: true, renewAt: true, autoRenew: true, plan: { select: { name: true } } },
  });
  return <section className="bill-card bill-plan">
    <h2>Upcoming renewals and expirations</h2>
    {!families.length && <p>No scheduled billing yet. Choose a family to start a paid period.</p>}
    {families.map(f => <div className="bill-line" key={f.id}>
      <a href={"/billing?familyId=" + f.id}>{f.name} · {f.plan.name}</a>
      <small>{f.autoRenew ? "Renews" : "Expires"} {date(f.renewAt!)}</small>
    </div>)}
  </section>;
}
