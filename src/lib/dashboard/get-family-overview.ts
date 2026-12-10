import { prisma } from "@/lib/prisma";
import { formatVitals } from "@/lib/measurements";
import { latestMeasurements } from "./latest-measurements";

export async function getFamilyOverview(familyId: string, viewerUserId: string) {
  const members = await prisma.familyMember.findMany({
    where: { familyId, family: { members: { some: { userId: viewerUserId } } } },
    select: { id: true, role: true, user: { select: { id: true, username: true, profile: { select: { name: true } } } } },
    orderBy: { createdAt: "asc" },
  });
  const readings = await latestMeasurements(members.map((m) => m.user.id), viewerUserId, familyId);
  return members.map((member) => {
    const measurements = readings.filter((r) => r.userId === member.user.id);
    return {
      id: member.id, userId: member.user.id, name: member.user.profile?.name || member.user.username,
      username: member.user.username, role: member.role,
      lastUpdatedAt: measurements.length ? new Date(Math.max(...measurements.map((m) => m.measuredAt.getTime()))) : null,
      vitals: formatVitals(measurements),
    };
  });
}
