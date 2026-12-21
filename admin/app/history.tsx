import { prisma } from "@/lib/prisma";
import { eventNames, type Change } from "../lib/changes";
import { byRecent, formatDate } from "../lib/directory";

export async function History({ id }: { id: string }) {
  const events = await prisma.adminEvent.findMany({
    where: { targetId: id }, take: 5, orderBy: [...byRecent],
    select: { id: true, action: true, createdAt: true },
  });
  return (
    <section className="panel detail-block history">
      <h2>Recent admin activity</h2>
      {events.map(e => (
        <div key={e.id} className="item">
          <strong>{({ "billing-renew": "Subscription renewed", "billing-fail": "Renewal failed", "billing-enable": "Auto-renewal enabled", "billing-disable": "Auto-renewal disabled" } as Record<string, string>)[e.action] || eventNames[e.action as Change["action"]] || (e.action === "plan-assign" ? "Plan changed" : "Account updated")}</strong>
          <span>{formatDate(e.createdAt, true)}</span>
        </div>
      ))}
      {!events.length && <p className="empty">No admin changes yet.</p>}
    </section>
  );
}
