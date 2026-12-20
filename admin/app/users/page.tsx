import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "../../lib/session";
import { byRecent, directoryUser, directoryQuery, formatDate, pageSize, type Query } from "../../lib/directory";
import { Console, Pager, Person, Status } from "../console";
import { Toolbar } from "../controls";

export default async function UsersPage({ searchParams }: { searchParams: Promise<Query> }) {
  const admin = await requireAdmin("users");
  const params = await searchParams;
  const { q, search, page, filter } = directoryQuery(params);
  const where: Prisma.UserWhereInput = {
    ...(q && { OR: [{ username: search }, { accountEmail: search }, { profile: { name: search } }] }),
    ...(filter === "suspended" && { suspendedAt: { not: null } }),
    ...(filter === "active" && { suspendedAt: null }),
    ...(filter === "linked" && { firebaseUid: { not: null } }),
    ...(filter === "legacy" && { firebaseUid: null }),
    ...(filter === "owner" && { familyMemberships: { some: { role: "OWNER" } } }),
  };
  const [total, users] = await prisma.$transaction([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where, select: directoryUser, take: pageSize, skip: (page - 1) * pageSize, orderBy: [...byRecent],
    }),
  ]);

  return (
    <Console admin={admin} section="Users">
      <section className="panel directory">
        <Toolbar key={q + filter} kind="users" q={q} filter={filter} options={{
          active: "Active", suspended: "Suspended", owner: "Family owners", linked: "Firebase", legacy: "Username only",
        }} />
        <div className="directory-head user-grid">
          <span>User ({total})</span><span>Account email</span><span>Families</span><span>Joined</span><span>Access</span>
        </div>
        {users.map(user => (
          <Link key={user.id} href={`/users/${user.id}`} className="directory-row user-grid">
            <Person user={user} />
            <span className="truncate secondary">{user.accountEmail || "Username only"}</span>
            <span className="count">{user._count.familyMemberships}<span className="mobile">{user._count.familyMemberships === 1 ? " family" : " families"}</span></span>
            <span className="row-date">{formatDate(user.createdAt)}</span>
            <Status suspended={!!user.suspendedAt} /><ChevronRight size={17} />
          </Link>
        ))}
        {!users.length && <p className="empty">No users found. Try another search or filter.</p>}
        <Pager path="/users" params={params} page={page} size={pageSize} total={total} />
      </section>
    </Console>
  );
}
