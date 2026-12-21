import { simulationEnabled } from "@/lib/billing";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { mb, storageFilter, usage } from "@/lib/plans";
import AppNavigation from "@/components/layout/app-navigation";
import { Checkout } from "./checkout";

function Meter({ name, used, max, unit = "" }: { name: string; used: number; max: number; unit?: string }) {
  return <div className="min-w-0">
    <div className="flex flex-wrap justify-between gap-2 text-sm">
      <span>{name}</span><strong>{used.toLocaleString("en-IN", { maximumFractionDigits: 3 })} / {max} {unit}</strong>
    </div>
    <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/20">
      <div className={used >= max ? "h-full bg-amber-300" : "h-full bg-teal-300"} style={{ width: Math.min(100, used / max * 100) + "%" }} />
    </div>
  </div>;
}

export default async function Subscription({ searchParams }: { searchParams: Promise<{ familyId?: string }> }) {
  const userId = (await auth())?.user?.id;
  if (!userId) redirect("/signin");
  const { familyId } = await searchParams;
  if (!familyId || typeof familyId !== "string") redirect("/family");
  const member = await prisma.familyMember.findUnique({
    where: { userId_familyId: { userId, familyId } },
    select: { role: true, family: { select: { name: true } } },
  });
  if (!member) redirect("/family");
  const { plan, planVersion, _count, bytes } = await usage(prisma, familyId);
  const plans = await prisma.plan.findMany({
    where: { OR: [{ active: true }, { id: plan.id }] }, orderBy: { price: "asc" },
  });
  const insights = plan.insights ? await prisma.medicalRecord.groupBy({
    by: ["uploadStatus"], where: { userId, ...storageFilter(familyId) },
    _count: true, _sum: { fileSize: true },
  }) : null;
  const canChange = member.role === "OWNER" && simulationEnabled();
  return <div className="flex min-h-screen">
    <AppNavigation familyId={familyId} familyName={member.family.name} familyRole={member.role} memberCount={_count.members} />
    <div className="mx-auto w-full min-w-0 max-w-6xl px-5 py-9 pb-24 lg:px-10">
      <h1 className="text-3xl font-semibold tracking-tight">Family plan</h1>
      {member.role === "OWNER" && <a className="mt-3 inline-block font-medium text-teal-800 underline" href={"/billing?familyId=" + familyId}>Billing, invoices and renewals →</a>}
      <section className="mt-6 rounded-2xl bg-teal-950 p-6 text-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold wrap-anywhere">{member.family.name}</h2>
          <span className="rounded-full bg-white/10 px-4 py-1 text-sm">{plan.name} · ₹{plan.price}/month</span>
        </div>
        <div className="mt-7 grid gap-7 sm:grid-cols-2">
          <Meter name="Members" used={_count.members} max={plan.members} />
          <Meter name="Shared storage" used={bytes / mb} max={plan.storageMB} unit="MB" />
        </div>
        <p className="mt-5 text-sm text-teal-100">Storage includes pending uploads. Sharing a file again uses no extra space.</p>
      </section>
      {(insights || plan.exportIndex) && <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold">Your uploads in this family</h2>
        {insights && <div className="mt-3 flex flex-wrap gap-4 text-sm">
          {insights.length === 0 && "No uploads yet."}
          {insights.map(group => <span key={group.uploadStatus}>
            {group._count} {group.uploadStatus.toLowerCase()} · {((group._sum.fileSize ?? 0) / mb).toFixed(3)} MB
          </span>)}
        </div>}
        {plan.exportIndex && <a className="mt-3 inline-block font-medium text-teal-800 underline" href={`/api/subscription/export?familyId=${familyId}`}>Download my report index (CSV)</a>}
      </section>}
      <h2 className="mt-9 text-xl font-semibold">Compare plans</h2>
      <p className="mt-2 text-sm text-slate-600">{member.role !== "OWNER" ? "Only the family owner can change plans." :
        canChange ? "Simulated checkout only. No charges. Auto-renewal is optional." : "Contact an administrator to change plans."}</p>
      <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {plans.map(p => <section key={p.id} className={`flex flex-col rounded-2xl border bg-white p-6 ${p.id === plan.id ? "border-teal-600" : "border-slate-200"}`}>
          <h3 className="text-lg font-semibold wrap-anywhere">{p.name}</h3>
          <p className="mt-2 text-sm text-slate-600"><strong className="text-3xl text-slate-950">₹{p.price}</strong> / month</p>
          <ul className="my-6 flex-1 space-y-2 text-sm text-slate-700">
            <li>{p.members} members including owner</li>
            <li>{p.storageMB % 1024 ? p.storageMB + " MB" : p.storageMB / 1024 + " GB"} shared storage</li>
            {p.insights && <li>Personal storage insights</li>}
            {p.exportIndex && <li>Personal report index CSV</li>}
          </ul>
          {p.id === plan.id ? <strong className="py-3 text-center text-sm text-teal-800">Current plan</strong> :
            canChange && (p.members < _count.members || p.storageMB * mb < bytes
              ? <p className="text-sm text-amber-800">Current usage exceeds this plan.</p>
              : <Checkout familyId={familyId} version={planVersion} plan={p} />)}
        </section>)}
      </div>
    </div>
  </div>;
}
