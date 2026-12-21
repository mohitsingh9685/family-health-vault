import { prisma } from "@/lib/prisma";
import { requireAdmin } from "../../lib/session";
import { Console } from "../console";
import { Editor } from "./editor";

export default async function Plans() {
  const admin = await requireAdmin("plans");
  const plans = await prisma.plan.findMany({ orderBy: { price: "asc" }, include: { _count: { select: { families: true } } } });
  return <Console admin={admin} section="Plans">
    <div className="panel-top plan-top">
      <p>Monthly prices in INR. Changes apply to all families on the plan.</p>
      <Editor />
    </div>
    <div className="tiers">
      {plans.map(({ _count, ...plan }) => <section key={plan.id} className="panel summary tier">
        <div className="summary-title"><h2>{plan.name}</h2>
          <span className={plan.active ? "status" : "status paused"}>{plan.active ? "Available" : "Hidden"}</span>
        </div>
        <p><b>₹{plan.price}</b> / month</p>
        <dl>
          <div><dt>Families</dt><dd>{_count.families}</dd></div>
          <div><dt>Members</dt><dd>{plan.members}</dd></div>
          <div><dt>Storage</dt><dd>{plan.storageMB.toLocaleString("en-IN")} MB</dd></div>
          <div><dt>Storage insights</dt><dd>{plan.insights ? "Included" : "—"}</dd></div>
          <div><dt>Report index CSV</dt><dd>{plan.exportIndex ? "Included" : "—"}</dd></div>
        </dl>
        <Editor key={plan.revision} plan={plan} />
      </section>)}
    </div>
  </Console>;
}
