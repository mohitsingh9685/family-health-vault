import { timingSafeEqual } from "node:crypto";
import { processStorageDeletions } from "@/lib/storage-cleanup";
import { pruneExpiredRateLimits } from "@/lib/auth/rate-limit";
import { pruneExpiredRecoveryTokens } from "@/lib/auth/account-recovery";
import { processFirebaseIdentityDeletions } from "@/lib/auth/firebase-accounts";

export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (!secret || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  await pruneExpiredRateLimits();
  await pruneExpiredRecoveryTokens();
  const result = await processStorageDeletions();
  const identities = await processFirebaseIdentityDeletions();
  return Response.json({ ...result, identities }, { status: result.failed || identities.failed ? 503 : 200, headers: { "Cache-Control": "no-store" } });
}
