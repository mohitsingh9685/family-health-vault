import "server-only";
import { prisma } from "@/lib/prisma";
import { byRecent, directoryFamily, identity, openInvites } from "./directory";

type Daily = { day: Date; users: number; families: number };

export async function overview() {
  // Group in the same time zone as the directory dates. Only counts leave PostgreSQL.
  const [days, linked, suspended, pending, users, families] = await prisma.$transaction([
    prisma.$queryRaw<Daily[]>`
      WITH registrations AS (
        SELECT "createdAt", true AS is_user FROM "User"
        UNION ALL
        SELECT "createdAt", false FROM "Family"
      )
      SELECT date_trunc('day', "createdAt" + interval '5 hours 30 minutes') AS "day",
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
  function series(length: number, daily: boolean) {
    let index = 0, users = 0, families = 0;
    return Array.from({ length }, (_, i) => {
      const offset = i - length + 1;
      const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + (daily ? 0 : offset),
        daily ? now.getUTCDate() + offset : 1));
      const end = new Date(date);
      if (daily) end.setUTCDate(date.getUTCDate() + 1);
      else end.setUTCMonth(date.getUTCMonth() + 1);
      while (index < days.length && days[index].day < end) {
        users += days[index].users;
        families += days[index].families;
        index++;
      }
      const label = date.toLocaleDateString("en-GB", {
        month: "short", timeZone: "UTC", ...(daily ? { day: "numeric" } : { year: "numeric" }),
      });
      return { label, users, families };
    });
  }
  const history = series(12, false);
  const daily = series(30, true);
  const { users: userTotal, families: familyTotal } = history[history.length - 1];
  return { history, daily, userTotal, familyTotal, linked, pending, suspended, users, families };
}
