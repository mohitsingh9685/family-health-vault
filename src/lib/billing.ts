import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { transaction } from "./transaction";
import { readJson, RequestError, requestErrorResponse } from "./http";
import { AuthorizationError, requireFamilyOwner } from "./auth/authorization";

export function stagingSimulationEnabled(env = process.env) {
  if (env.FHV_ENVIRONMENT !== "staging" || env.BILLING_MODE !== "simulated") return false;
  const url = parseDatabaseUrl(env.DATABASE_URL);
  return url?.pathname === "/fhv_staging" && !url.searchParams.has("dbname");
}

function parseDatabaseUrl(value?: string) {
  return value && URL.canParse(value) ? new URL(value) : undefined;
}

export function simulationEnabled() {
  if (process.env.FHV_ENVIRONMENT === "staging") return stagingSimulationEnabled();
  const url = parseDatabaseUrl(process.env.DATABASE_URL);
  return process.env.NODE_ENV !== "production" && !process.env.VERCEL &&
    !!url && ["localhost", "127.0.0.1", "postgres"].includes(url.hostname);
}

// Preserve the original Indian calendar day across February and short months.
export function term(start: Date, anchor?: number | null) {
  const offset = 330 * 60000;
  const date = new Date(start.getTime() + offset);
  const billingDay = anchor ?? date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + 2, 0);
  date.setUTCDate(Math.min(billingDay, date.getUTCDate()));
  return { billingDay, renewAt: new Date(date.getTime() - offset) };
}

type Family = Prisma.FamilyGetPayload<{ include: { plan: true } }>;

export async function recordAttempt(tx: Prisma.TransactionClient, family: Pick<Family, "id" | "name">,
  plan: Family["plan"], source: "Owner" | "Admin" | "Automatic", kind: "Checkout" | "Renewal",
  paid: boolean, periodStart: Date, periodEnd: Date) {
  await tx.payment.create({ data: {
    familyId: family.id, familyName: family.name, planName: plan.name, amount: plan.price,
    kind, source, paid, periodStart, periodEnd,
  } });
}

const schema = z.strictObject({
  familyId: z.uuid(), revision: z.int().positive(), version: z.int().nonnegative(),
  action: z.enum(["enable", "disable", "renew", "fail"]),
});

async function renew(tx: Prisma.TransactionClient, family: Family, source: "Owner" | "Admin" | "Automatic", paid: boolean) {
  const now = new Date();
  const active = family.renewAt && family.renewAt > now;
  const start = active ? family.renewAt! : now;
  const next = term(start, active || source === "Automatic" ? family.billingDay : null);
  await recordAttempt(tx, family, family.plan, source, "Renewal", paid, start, next.renewAt);
  if (paid) await tx.family.update({
    where: { id: family.id, planVersion: family.planVersion },
    data: { ...next, planVersion: { increment: 1 } },
  });
}

export async function billingAction(request: Request, actor: { adminUid: string } | { ownerId: string }) {
  if (!simulationEnabled()) return new Response(null, { status: 403 });
  try {
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError("Invalid billing request.");
    const { familyId, revision, version, action } = parsed.data;
    await transaction(async tx => {
      if ("ownerId" in actor) await requireFamilyOwner(actor.ownerId, familyId, tx);
      const family = await tx.family.findUnique({ where: { id: familyId }, include: { plan: true } });
      if (!family || family.planVersion !== version || family.plan.revision !== revision)
        throw new RequestError("Plan changed. Refresh billing to continue.", 409);
      if (action === "enable" || action === "disable") {
        const autoRenew = action === "enable";
        if (family.autoRenew === autoRenew || (autoRenew && (!family.plan.price || !family.renewAt || family.renewAt <= new Date())))
          throw new RequestError("Refresh billing and check your paid period.", 409);
        await tx.family.update({ where: { id: familyId, planVersion: version },
          data: { autoRenew, planVersion: { increment: 1 } } });
      } else {
        if (!family.plan.price) throw new RequestError("This plan is free.", 409);
        await renew(tx, family, "adminUid" in actor ? "Admin" : "Owner", action === "renew");
      }
      if ("adminUid" in actor) await tx.adminEvent.create({ data: {
        actorUid: actor.adminUid, targetId: familyId, action: "billing-" + action,
      } });
    });
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof AuthorizationError) return new Response(null, { status: 403 });
    return requestErrorResponse(error) ?? new Response(null, { status: 500 });
  }
}

export async function processDue() {
  const result = { renewed: 0, expired: 0, skipped: 0, failed: 0 };
  if (!simulationEnabled()) return result;
  const now = new Date();
  const due = await prisma.family.findMany({ where: { renewAt: { lte: now } },
    orderBy: [{ renewAt: "asc" }, { id: "asc" }], take: 100, select: { id: true } });
  for (const { id } of due) {
    try {
      const outcome = await transaction(async tx => {
        const family = await tx.family.findUnique({ where: { id }, include: { plan: true } });
        if (!family?.renewAt || family.renewAt > now) return "skipped";
        if (family.autoRenew && family.plan.price) {
          await renew(tx, family, "Automatic", true);
          return "renewed";
        }
        await tx.family.update({ where: { id, planVersion: family.planVersion }, data: {
          planId: family.plan.price ? "free" : family.planId, renewAt: null, billingDay: null,
          autoRenew: false, planVersion: { increment: 1 },
        } });
        return "expired";
      });
      result[outcome]++;
    } catch {
      console.error("Scheduled billing failed for a family", id);
      result.failed++;
    }
  }
  return result;
}
