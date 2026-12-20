import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { stagingSimulationEnabled, term } from "../src/lib/billing";
import { prisma } from "../src/lib/prisma";

if (!stagingSimulationEnabled() || new URL(process.env.DATABASE_URL!).hostname !== "staging-db") {
  throw new Error("Run this check inside the local staging family container.");
}

const route = "http://family:3000/api/cron/billing-renewals";
const host = { signal: AbortSignal.timeout(5000) };
try {
  assert.equal((await fetch(route, host)).status, 401);
  assert.equal((await fetch(route, { ...host, headers: { Authorization: "Bearer invalid" } })).status, 401);
  assert.equal((await fetch("http://admin:3001/signin", host)).status, 200);

  const due = new Date(Date.now() + 2000);
  const fixture = await prisma.family.create({
    data: { name: "Staging renewal check " + randomUUID(), planId: "premium", autoRenew: true,
      renewAt: due, billingDay: term(due).billingDay },
  });
  console.info("Created synthetic Premium subscription. Waiting for the scheduler.", fixture.id);
  try {
    for (let attempt = 0; attempt < 45; attempt++) {
      const current = await prisma.family.findUniqueOrThrow({ where: { id: fixture.id } });
      if (current.renewAt && current.renewAt > due) {
        const payments = await prisma.payment.findMany({ where: { familyId: fixture.id } });
        assert.equal(payments.length, 1);
        const [payment] = payments;
        assert.equal(payment.paid, true);
        assert.equal(payment.source, "Automatic");
        assert.equal(payment.kind, "Renewal");
        assert.equal(payment.amount, 199);
        assert.equal(current.planId, "premium");
        assert.equal(current.planVersion, 1);
        assert.equal(current.autoRenew, true);
        assert.deepEqual(current.renewAt, payment.periodEnd);
        assert.deepEqual(term(payment.periodStart, fixture.billingDay).renewAt, payment.periodEnd);
        console.info("PASS. One simulated payment and invoice record, with renewal through", payment.periodEnd.toISOString());
        break;
      }
      if (attempt === 44) throw new Error("No scheduled renewal was recorded within 90 seconds");
      await delay(2000);
    }
  } finally {
    await prisma.family.delete({ where: { id: fixture.id } });
  }
} finally {
  await prisma.$disconnect();
}
