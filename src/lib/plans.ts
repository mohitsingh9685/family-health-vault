import { recordAttempt, term } from "./billing";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { RequestError } from "./http";

export const mb = 1024 * 1024;
export const assignment = z.strictObject({
  familyId: z.uuid(), planId: z.string().min(1).max(40),
  revision: z.int().positive(), version: z.int().nonnegative(),
});

export function storageFilter(familyId: string) {
  // The original S3 prefix is immutable, even after a share is revoked.
  return { storageKey: { startsWith: `medical/${familyId}/` } };
}

export async function usage(tx: Prisma.TransactionClient, familyId: string) {
  const family = await tx.family.findUniqueOrThrow({
    where: { id: familyId },
    select: { id: true, name: true, plan: true, planVersion: true, _count: { select: { members: true } } },
  });
  const total = await tx.medicalRecord.aggregate({
    where: storageFilter(familyId), _sum: { fileSize: true },
  });
  return { ...family, bytes: total._sum.fileSize ?? 0 };
}

export async function checkSeat(tx: Prisma.TransactionClient, id: string) {
  const family = await tx.family.findUniqueOrThrow({
    where: { id }, select: { plan: true, _count: { select: { members: true } } },
  });
  if (family._count.members >= family.plan.members) {
    throw new RequestError("Family member limit reached. Ask the owner to upgrade the plan.", 409);
  }
}

export async function assign(tx: Prisma.TransactionClient, input: z.infer<typeof assignment>, outcome?: "paid" | "failed") {
  const { familyId, planId, revision, version } = input;
  const plan = await tx.plan.findUnique({ where: { id: planId } });
  if (!plan?.active || plan.revision !== revision)
    throw new RequestError("This offer has changed. Refresh to see current plans.", 409);
  const current = await usage(tx, familyId);
  if (current.plan.id === planId || current.planVersion !== version)
    throw new RequestError("The family plan changed. Refresh before continuing.", 409);
  if (current.bytes > plan.storageMB * mb || current._count.members > plan.members)
    throw new RequestError("Current usage exceeds this plan. Reduce storage or members first.", 409);
  const start = new Date();
  const cycle = plan.price && outcome ? term(start) : { renewAt: null, billingDay: null };
  if (cycle.renewAt) {
    await recordAttempt(tx, current, plan, "Owner", "Checkout", outcome === "paid", start, cycle.renewAt);
    if (outcome === "failed") return;
  } else if (outcome === "failed") throw new RequestError("No payment required.");
  await tx.family.update({
    where: { id: familyId, planVersion: version },
    data: { ...cycle, autoRenew: false, planId, planVersion: { increment: 1 } }, select: { id: true },
  });
}
