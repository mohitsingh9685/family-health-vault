import assert from "node:assert/strict";
import { after, test } from "node:test";
import { prisma } from "../../src/lib/prisma";
import { reserveAttempt } from "../../src/lib/auth/rate-limit";
import { latestMeasurements } from "../../src/lib/dashboard/latest-measurements";
import { processStorageDeletions } from "../../src/lib/storage-cleanup";

if (!new URL(process.env.DATABASE_URL!).pathname.startsWith("/fhv_test_")) throw new Error("Isolated test database required");
after(() => prisma.$disconnect());

test("parallel login attempts cannot exceed the reserved budget", async () => {
  const attempts = await Promise.all(Array.from({ length: 30 }, () => reserveAttempt("concurrent-test", 5, 60000)));
  assert.equal(attempts.filter(Boolean).length, 5);
});

test("database enforces share ownership, membership and revocation", async () => {
  const owner = await prisma.user.create({ data: { username: "db_owner", passwordHash: "test" } });
  const viewer = await prisma.user.create({ data: { username: "db_viewer", passwordHash: "test" } });
  const family = await prisma.family.create({ data: { name: "Test", members: { create: [{ userId: owner.id, role: "OWNER" }, { userId: viewer.id }] } } });
  const record = await prisma.medicalRecord.create({ data: { userId: viewer.id, title: "Written report", type: "BLOOD_REPORT", accesses: { create: { familyId: family.id } } } });
  assert.equal(await prisma.medicalRecordAccess.count({ where: { medicalRecordId: record.id } }), 1);
  await assert.rejects(prisma.familyMember.update({ where: { userId_familyId: { userId: viewer.id, familyId: family.id } }, data: { role: "OWNER" } }));
  await prisma.familyMember.delete({ where: { userId_familyId: { userId: viewer.id, familyId: family.id } } });
  assert.equal(await prisma.medicalRecordAccess.count({ where: { medicalRecordId: record.id } }), 0);
  await assert.rejects(prisma.medicalRecordAccess.create({ data: { medicalRecordId: record.id, ownerId: viewer.id, familyId: family.id } }));
  await assert.rejects(prisma.medicalRecordAccess.create({ data: { medicalRecordId: record.id, ownerId: owner.id, familyId: family.id } }));
  assert.ok(await prisma.medicalRecord.findUnique({ where: { id: record.id } }));
});

test("latest readings remain visible after more than twenty readings of another type", async () => {
  const user = await prisma.user.create({ data: { username: "db_vitals", passwordHash: "test" } });
  await prisma.healthMeasurement.create({ data: { userId: user.id, type: "WEIGHT", value: 70, unit: "kg", measuredAt: new Date("2025-01-01") } });
  await prisma.healthMeasurement.createMany({ data: Array.from({ length: 30 }, (_, i) => ({ userId: user.id, type: "BLOOD_SUGAR", value: 100 + i, unit: "mg/dL", measuredAt: new Date(2026, 0, i + 1) })) });
  const latest = await latestMeasurements([user.id], user.id);
  assert.equal(latest.length, 2);
  assert.equal(latest.find((r) => r.type === "WEIGHT")?.value?.toString(), "70");
  assert.equal((await latestMeasurements([user.id], "another-user")).length, 0);
});

test("account cascades queue file deletion and failed storage operations retry", async () => {
  const user = await prisma.user.create({ data: { username: "db_delete", passwordHash: "test" } });
  await prisma.medicalRecord.create({ data: { userId: user.id, title: "Report", type: "BLOOD_REPORT", storageKey: "medical/test-delete", createdAt: new Date("2025-01-01") } });
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL TIME ZONE 'Asia/Kolkata'`;
    await tx.user.delete({ where: { id: user.id } });
  });
  assert.ok(await prisma.storageDeletion.findUnique({ where: { storageKey: "medical/test-delete" } }));
  const failed = await processStorageDeletions(async () => { throw new Error("Storage unavailable"); });
  assert.equal(failed.failed, 1);
  assert.equal(await prisma.storageDeletion.count(), 1);
  await prisma.storageDeletion.updateMany({ data: { availableAt: new Date(0) } });
  const deleted: string[] = [];
  const result = await processStorageDeletions(async (key) => { deleted.push(key); });
  assert.equal(result.deleted, 1);
  assert.deepEqual(deleted, ["medical/test-delete"]);
  assert.equal(await prisma.storageDeletion.count(), 0);
});

test("sharing during membership removal cannot leave a surviving grant", async () => {
  for (let i = 0; i < 5; i++) {
    const user = await prisma.user.create({ data: { username: `share_race_${i}`, passwordHash: "test" } });
    const family = await prisma.family.create({ data: { name: "Sharing race", members: { create: { userId: user.id } } } });
    const measurement = await prisma.healthMeasurement.create({ data: { userId: user.id, type: "WEIGHT", value: 70, unit: "kg", measuredAt: new Date("2025-01-01") } });
    const results = await Promise.allSettled([
      prisma.healthMeasurementAccess.create({ data: { measurementId: measurement.id, ownerId: user.id, familyId: family.id } }),
      prisma.familyMember.deleteMany({ where: { familyId: family.id, userId: user.id } }),
    ]);
    assert.equal(results[1].status, "fulfilled");
    assert.equal(await prisma.healthMeasurementAccess.count({ where: { measurementId: measurement.id } }), 0);
    assert.ok(await prisma.healthMeasurement.findUnique({ where: { id: measurement.id } }));
  }
});
