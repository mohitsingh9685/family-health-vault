import { Prisma, type HealthMeasurement } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

// One latest row per person AND type: frequent readings of one type cannot
// hide another type. Family access is checked inside this same query.
export async function latestMeasurements(userIds: string[], viewerId: string, familyId?: string) {
  if (!userIds.length) return [];
  const visibility = familyId ? Prisma.sql`
    EXISTS (SELECT 1 FROM "FamilyMember" viewer WHERE viewer."familyId" = ${familyId} AND viewer."userId" = ${viewerId})
    AND EXISTS (SELECT 1 FROM "FamilyMember" owner WHERE owner."familyId" = ${familyId} AND owner."userId" = m."userId")
    AND (m."userId" = ${viewerId} OR EXISTS (
      SELECT 1 FROM "HealthMeasurementAccess" a WHERE a."measurementId" = m.id AND a."familyId" = ${familyId}
    ))` : Prisma.sql`m."userId" = ${viewerId}`;
  return prisma.$queryRaw<HealthMeasurement[]>`
    SELECT DISTINCT ON (m."userId", m.type) m.* FROM "HealthMeasurement" m
    WHERE m."userId" IN (${Prisma.join(userIds)}) AND m."measuredAt" <= NOW()
      AND m.type IN ('BLOOD_PRESSURE', 'WEIGHT', 'BLOOD_SUGAR', 'OXYGEN_SATURATION')
      AND ${visibility}
    ORDER BY m."userId", m.type, m."measuredAt" DESC, m.id DESC
  `;
}
