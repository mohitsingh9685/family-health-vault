import { z } from "zod";
import { assign, assignment } from "@/lib/plans";
import { readJson, RequestError, requestErrorResponse } from "@/lib/http";
import { transaction } from "@/lib/transaction";
import { canAccess } from "../../../lib/permissions";
import { sameOrigin } from "../../../lib/origin";
import { currentAdmin } from "../../../lib/session";

const fields = z.strictObject({
  name: z.string().trim().min(1).max(40), price: z.int().min(0).max(1000000),
  storageMB: z.int().positive().max(10000000), members: z.int().positive().max(100000),
  insights: z.boolean(), exportIndex: z.boolean(), active: z.boolean(),
});
const schema = z.discriminatedUnion("action", [
  assignment.extend({ action: z.literal("assign") }),
  fields.extend({ action: z.literal("create") }),
  fields.extend({ action: z.literal("edit"), id: z.string(), revision: z.int() }),
]);

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  try {
    const actor = await currentAdmin();
    if (!actor) return new Response(null, { status: 401 });
    if (!canAccess(actor, "plans")) return new Response(null, { status: 403 });
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError("Check the name, price and limits.");
    const change = parsed.data;
    if (change.action === "assign" && !canAccess(actor, "families")) return new Response(null, { status: 403 });
    await transaction(async tx => {
      let targetId: string;
      if (change.action === "assign") {
        await assign(tx, change);
        targetId = change.familyId;
      } else {
        const { name, price, members, storageMB, active, insights, exportIndex } = change;
        const data = { name, price, members, storageMB, active, insights, exportIndex };
        if (change.action === "edit") {
          if (change.id === "free" && (price || !active)) throw new RequestError("Free must remain available at ₹0.");
          targetId = change.id;
          await tx.plan.update({ where: { id: targetId, revision: change.revision },
            data: { ...data, revision: { increment: 1 } } });
        } else {
          targetId = (await tx.plan.create({ data })).id;
        }
      }
      await tx.adminEvent.create({ data: { actorUid: actor.uid, targetId, action: "plan-" + change.action,
        relatedId: change.action === "assign" ? change.planId : null } });
    });
    return new Response(null, { status: 204 });
  } catch (error) {
    return requestErrorResponse(error) ?? new Response(null, { status: 500 });
  }
}
