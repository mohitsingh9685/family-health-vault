import { billingAction } from "@/lib/billing";
import { canAccess } from "../../../lib/permissions";
import { sameOrigin } from "../../../lib/origin";
import { currentAdmin } from "../../../lib/session";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const actor = await currentAdmin();
  if (!actor) return new Response(null, { status: 401 });
    if (!canAccess(actor, "billing")) return new Response(null, { status: 403 });
  return billingAction(request, { adminUid: actor.uid });
}
