import { z } from "zod";
import { simulationEnabled } from "@/lib/billing";
import { auth } from "@/auth";
import { AuthorizationError, requireFamilyOwner } from "@/lib/auth/authorization";
import { readJson, requestErrorResponse } from "@/lib/http";
import { assign, assignment } from "@/lib/plans";
import { transaction } from "@/lib/transaction";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return new Response(null, { status: 401 });
  const origin = request.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== request.headers.get("host") ||
      !origin.startsWith(process.env.NODE_ENV === "production" ? "https://" : "http://"))
    return new Response(null, { status: 403 });
  if (!simulationEnabled())
    return Response.json({ error: "Demo checkout is available in development and staging." }, { status: 403 });
  try {
    const input = assignment.extend({ failed: z.boolean().optional() }).safeParse(await readJson(request));
    if (!input.success) return Response.json({ error: "Invalid plan selection." }, { status: 400 });
    await transaction(async tx => {
      await requireFamilyOwner(session.user.id, input.data.familyId, tx);
      await assign(tx, input.data, input.data.failed ? "failed" : "paid");
    });
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof AuthorizationError) return new Response(null, { status: 403 });
    return requestErrorResponse(error) ?? new Response(null, { status: 500 });
  }
}
