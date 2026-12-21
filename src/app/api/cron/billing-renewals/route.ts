import { timingSafeEqual } from "node:crypto";
import { processDue, stagingSimulationEnabled } from "@/lib/billing";

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!stagingSimulationEnabled()) return new Response(null, { status: 404 });

  const secret = process.env.BILLING_CRON_SECRET;
  if (!secret || secret.length < 32) return new Response(null, { status: 503 });
  const expected = Buffer.from("Bearer " + secret);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return new Response(null, { status: 401 });
  }

  const result = await processDue();
  return Response.json(result, {
    status: result.failed ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
