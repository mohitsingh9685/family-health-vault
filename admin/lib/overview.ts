import "server-only";
import { prisma } from "@/lib/prisma";
import { byRecent, directoryFamily, identity, openInvites } from "./directory";

type Monthly = { month: Date; users: number; families: number };

export async function overview() {
  // Group in the same time zone as the directory dates. Only counts leave PostgreSQL.
  const [months, linked, suspended, pending, users, families] = await prisma.$transaction([
    prisma.$queryRaw<Monthly[]>`
      WITH registrations AS (
        SELECT "createdAt", true AS is_user FROM "User"
        UNION ALL
        SELECT "createdAt", false FROM "Family"
      )
      SELECT date_trunc('month', "createdAt" + interval '5 hours 30 minutes') AS "month",
        count(*) FILTER (WHERE is_user)::int AS users,
        count(*) FILTER (WHERE NOT is_user)::int AS families
      FROM registrations GROUP BY 1 ORDER BY 1`,
    prisma.user.count({ where: { firebaseUid: { not: null } } }),
    prisma.user.count({ where: { suspendedAt: { not: null } } }),
    prisma.familyInvitation.count({ where: openInvites() }),
    prisma.user.findMany({ take: 5, orderBy: [...byRecent], select: { ...identity, createdAt: true } }),
    prisma.family.findMany({ take: 5, orderBy: [...byRecent], select: directoryFamily() }),
  ], { isolationLevel: "RepeatableRead" });

  const now = new Date(Date.now() + 330 * 60_000);
  let index = 0, userTotal = 0, familyTotal = 0;
  const history = Array.from({ length: 12 }, (_, i) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1));
    while (index < months.length && months[index].month <= date) {
      userTotal += months[index].users;
      familyTotal += months[index].families;
      index++;
    }
    return {
      label: date.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }),
      users: userTotal, families: familyTotal,
    };
  });
  return { history, userTotal, familyTotal, linked, pending, suspended, users, families };
}
