import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";

export function rateLimitKey(scope: string, identity: string) {
  return createHash("sha256").update(`${scope}:${identity}`).digest("hex");
}

// Reserve BEFORE expensive work. Concurrent attempts cannot all pass a read
// of the same counter. Database storage works across serverless instances.
export async function reserveAttempt(key: string, maximum: number, windowMs: number) {
  const now = new Date();
  const cutoff = new Date(now.getTime() - windowMs);
  const rows = await prisma.$queryRaw<{ failedAttempts: number }[]>`
    INSERT INTO "LoginRateLimit" (key, "failedAttempts", "windowStartedAt", "updatedAt")
    VALUES (${key}, 1, ${now}, ${now})
    ON CONFLICT (key) DO UPDATE SET
      "failedAttempts" = CASE WHEN "LoginRateLimit"."windowStartedAt" <= ${cutoff} THEN 1 ELSE "LoginRateLimit"."failedAttempts" + 1 END,
      "windowStartedAt" = CASE WHEN "LoginRateLimit"."windowStartedAt" <= ${cutoff} THEN ${now} ELSE "LoginRateLimit"."windowStartedAt" END,
      "updatedAt" = ${now}
    WHERE "LoginRateLimit"."windowStartedAt" <= ${cutoff} OR "LoginRateLimit"."failedAttempts" < ${maximum}
    RETURNING "failedAttempts"
  `;
  return rows.length === 1;
}

export async function pruneExpiredRateLimits() {
  return prisma.loginRateLimit.deleteMany({
    where: { updatedAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
  });
}
