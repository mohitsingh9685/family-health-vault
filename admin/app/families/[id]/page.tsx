import { canAccess } from "../../../lib/permissions";
import { Assign } from "../../plans/editor";
import { usage, mb } from "@/lib/plans";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "../../../lib/session";
import { byRecent, directoryQuery, formatDate, identity, openInvites, pageSize, userName, type Query } from "../../../lib/directory";
import { Console, FamilyName, Pager, Person } from "../../console";
import { ChangeButton } from "../../controls";
import { History } from "../../history";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Query> };

export default async function FamilyPage({ params, searchParams }: Props) {
  const admin = await requireAdmin("families");
  const { id } = await params;
  const query = await searchParams;
  const { page } = directoryQuery(query);
  const invitePage = directoryQuery({ page: query.invitePage }).page;
  const pending = openInvites();
  const [family, owner] = await prisma.$transaction([
    prisma.family.findUnique({
      where: { id },
      select: {
        name: true, updatedAt: true, createdAt: true,
        members: {
          select: { id: true, role: true, user: { select: identity } },
          orderBy: [{ role: "asc" }, ...byRecent], skip: (page - 1) * pageSize, take: pageSize,
        },
        invitations: {
          where: pending, select: { id: true, expiresAt: true, createdAt: true },
          orderBy: [...byRecent], skip: (invitePage - 1) * pageSize, take: pageSize,
        },
        _count: { select: { members: true, invitations: { where: pending } } },
      },
    }),
    prisma.familyMember.findFirst({
      where: { familyId: id, role: "OWNER" }, select: { id: true, user: { select: identity } },
    }),
  ], { isolationLevel: "RepeatableRead" });
  if (!family) notFound();
  const limits = await usage(prisma, id);
  const options = await prisma.plan.findMany({ where: { active: true, id: { not: limits.plan.id } }, orderBy: { price: "asc" } });
  const path = `/families/${id}`;
  return (
    <Console admin={admin} section="Families">
      <Link className="back" href="/families"><ArrowLeft size={16} /> All families</Link>
      <div className="details">
        <section className="panel summary">
          <div className="summary-title"><FamilyName name={family.name} /></div>
          <dl>
            <div><dt>Owner</dt><dd>{owner
              ? <Link href={`/users/${owner.user.id}`}>{userName(owner.user)}</Link> : "No owner"}</dd></div>
            <div><dt>Created</dt><dd>{formatDate(family.createdAt, true)}</dd></div>
            <div><dt>Subscription</dt><dd>{limits.plan.name} · ₹{limits.plan.price}/month</dd></div>
            <div><dt>Capacity</dt><dd>{family._count.members} / {limits.plan.members} members</dd>
              <dd>{(limits.bytes / mb).toFixed(2)} / {limits.plan.storageMB} MB</dd></div>
          </dl>
          <div className="actions">
          {canAccess(admin, "billing") && <Link href={"/billing?familyId=" + id}>Billing and renewals →</Link>}
          {canAccess(admin, "plans") && <Assign familyId={id} version={limits.planVersion} options={options} />}
          <ChangeButton label="Rename family"
            description={`This changes the name of ${family.name} for all members.`}
            change={{ action: "rename", id, version: family.updatedAt.toISOString(), name: family.name }} /></div>
        </section>
        <div className="stack">
          <section className="panel detail-block">
            <h2>Members ({family._count.members})</h2>
            {family.members.map(member => (
              <div key={member.id} className="item member">
                <Link href={`/users/${member.user.id}`}><Person user={member.user} /></Link>
                <span>{member.role === "OWNER" ? "Owner" : "Member"}{member.user.suspendedAt && " (suspended)"}</span>
                {owner && member.role === "MEMBER" && !member.user.suspendedAt &&
                  <ChangeButton label="Transfer ownership"
                    change={{ action: "transfer", id, ownerId: owner.id, memberId: member.id }}
                    description={`Make @${member.user.username} the owner of ${family.name}? @${owner.user.username} will stay as a member. All unused invitations will be revoked.`} />}
              </div>
            ))}
            <Pager path={path} params={query} page={page} size={pageSize} total={family._count.members} />
          </section>
          <section className="panel detail-block">
            <h2>Pending invites ({family._count.invitations})</h2>
            {family.invitations.map(invite => (
              <div key={invite.id} className="item invitation">
                <span>Created {formatDate(invite.createdAt, true)}<small>Expires {formatDate(invite.expiresAt, true)}</small></span>
                <ChangeButton label="Revoke invite" danger change={{ action: "revoke", id, invitationId: invite.id }}
                  description={`The invitation created on ${formatDate(invite.createdAt, true)} will no longer let anyone join ${family.name}.`} />
              </div>
            ))}
            {!family._count.invitations && <p className="empty">No pending invites.</p>}
            <Pager path={path} params={query} page={invitePage} size={pageSize} total={family._count.invitations} param="invitePage" />
          </section>
          <History id={id} />
        </div>
      </div>
    </Console>
  );
}
