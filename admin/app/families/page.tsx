import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "../../lib/session";
import { byRecent, directoryFamily, directoryQuery, formatDate, openInvites, pageSize, userName, type Query } from "../../lib/directory";
import { Console, FamilyName, Pager } from "../console";
import { Toolbar } from "../controls";

export default async function FamiliesPage({ searchParams }: { searchParams: Promise<Query> }) {
  const admin = await requireAdmin("families");
  const params = await searchParams;
  const { q, search, page, filter } = directoryQuery(params);
  const where: Prisma.FamilyWhereInput = {
    ...(q && { OR: [
      { name: search },
      { members: { some: { role: "OWNER", user: { OR: [{ username: search }, { profile: { name: search } }] } } } },
    ] }),
    ...(filter === "invites" && { invitations: { some: openInvites() } }),
    ...(filter === "shared" && { members: { some: { role: "MEMBER" } } }),
    ...(filter === "solo" && { members: { none: { role: "MEMBER" } } }),
  };
  const [total, families] = await prisma.$transaction([
    prisma.family.count({ where }),
    prisma.family.findMany({
      where, select: { ...directoryFamily(), plan: { select: { name: true } } }, take: pageSize, skip: (page - 1) * pageSize, orderBy: [...byRecent],
    }),
  ]);
  return (
    <Console admin={admin} section="Families">
      <section className="panel directory">
        <Toolbar key={q + filter} kind="families" q={q} filter={filter} options={{
          invites: "Pending invites", shared: "Multiple members", solo: "Owner only",
        }} />
        <div className="directory-head family-grid">
          <span>Family ({total})</span><span>Owner</span><span>Members</span><span>Pending invites</span><span>Created</span>
        </div>
        {families.map(family => (
          <Link key={family.id} href={`/families/${family.id}`} className="directory-row family-grid">
            <FamilyName name={family.name} plan={family.plan.name} />
            <span className="truncate secondary"><span className="mobile">Owner • </span>
              {family.members[0] ? userName(family.members[0].user) : "No owner"}
            </span>
            <span className="count">{family._count.members}<span className="mobile">{family._count.members === 1 ? " member" : " members"}</span></span>
            <span className="invites">{family._count.invitations}<span className="mobile">{family._count.invitations === 1 ? " invite" : " invites"}</span></span>
            <span className="row-date">{formatDate(family.createdAt)}</span><ChevronRight size={17} />
          </Link>
        ))}
        {!families.length && <p className="empty">No families found. Try another search or filter.</p>}
        <Pager path="/families" params={params} page={page} size={pageSize} total={total} />
      </section>
    </Console>
  );
}
