import { prisma } from "@/lib/prisma";
import { deleteStoredFile } from "@/lib/s3";

export async function processStorageDeletions(remove = deleteStoredFile) {
  // Stale upload preparation and failed uploads must not accumulate indefinitely.
  await prisma.medicalRecord.deleteMany({
    where: {
      storageKey: { not: null },
      uploadStatus: { in: ["PENDING", "FAILED"] },
      createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    },
  });
  const now = new Date();
  const jobs = await prisma.storageDeletion.findMany({
    where: { availableAt: { lte: now }, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
    orderBy: { availableAt: "asc" }, take: 25,
  });
  let deleted = 0;
  let failed = 0;
  for (const job of jobs) {
    const leaseUntil = new Date(Date.now() + 5 * 60 * 1000);
    const claimed = await prisma.storageDeletion.updateMany({
      where: { storageKey: job.storageKey, availableAt: { lte: now }, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
      data: { leaseUntil, attempts: { increment: 1 } },
    });
    if (!claimed.count) continue;
    try {
      await remove(job.storageKey);
      await prisma.storageDeletion.deleteMany({ where: { storageKey: job.storageKey, leaseUntil } });
      deleted++;
    } catch {
      // Never log medical filenames, object keys, or signed URLs.
      failed++;
      await prisma.storageDeletion.updateMany({
        where: { storageKey: job.storageKey, leaseUntil },
        data: { leaseUntil: null, availableAt: new Date(Date.now() + Math.min(24 * 60, 2 ** Math.min(job.attempts, 10)) * 60_000) },
      });
    }
  }
  return { deleted, failed, pending: await prisma.storageDeletion.count() };
}
