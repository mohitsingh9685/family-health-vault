import "server-only";
import type { Prisma } from "@/generated/prisma/client";

export type Query = Record<string, string | string[] | undefined>;
export const pageSize = 15;

export function directoryQuery(params: Query) {
  const page = Number(params.page);
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  return {
    q,
    filter: typeof params.filter === "string" ? params.filter : "",
    search: { contains: q.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const },
    page: Number.isSafeInteger(page) && page > 0 && page <= 1000000 ? page : 1,
  };
}

export const byRecent = [{ createdAt: "desc" }, { id: "desc" }] as const;
export const identity = {
  id: true, username: true, suspendedAt: true, profile: { select: { name: true } },
};
export const directoryUser = {
  ...identity, createdAt: true, accountEmail: true, _count: { select: { familyMemberships: true } },
};
export function openInvites() {
  return { acceptedAt: null, expiresAt: { gt: new Date() } };
}

export function directoryFamily() {
  return {
    id: true, name: true, createdAt: true,
    members: {
      where: { role: "OWNER" }, take: 1,
      select: { user: { select: { username: true, profile: { select: { name: true } } } } },
    },
    _count: { select: { members: true, invitations: { where: openInvites() } } },
  } satisfies Prisma.FamilySelect;
}

export function formatDate(date: Date, time = false) {
  return date.toLocaleString("en-GB", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric",
    ...(time ? { hour: "2-digit", minute: "2-digit", hour12: true, timeZoneName: "short" } : {}),
  });
}

export function userName(user: { username: string; profile: { name: string } | null }) {
  return user.profile?.name || "@" + user.username;
}
