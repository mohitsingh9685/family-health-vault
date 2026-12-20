import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { isAdminUid, requireAdmin } from "../../../lib/session";
import { byRecent, directoryQuery, directoryUser, formatDate, pageSize, type Query } from "../../../lib/directory";
import { Console, FamilyName, Pager, Person, Status } from "../../console";
import { ChangeButton } from "../../controls";
import { History } from "../../history";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Query> };

export default async function UserPage({ params, searchParams }: Props) {
  const admin = await requireAdmin("users");
  const { id } = await params;
  const query = await searchParams;
  const { page } = directoryQuery(query);
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      ...directoryUser, firebaseUid: true, updatedAt: true,
      familyMemberships: {
        select: { role: true, family: { select: { id: true, name: true } } },
        skip: (page - 1) * pageSize, take: pageSize, orderBy: [...byRecent],
      },
    },
  });
  if (!user) notFound();
  const version = user.updatedAt.toISOString();
  const count = user._count.familyMemberships;
  return (
    <Console admin={admin} section="Users">
      <Link className="back" href="/users"><ArrowLeft size={16} /> All users</Link>
      <div className="details">
        <section className="panel summary">
          <div className="summary-title"><Person user={user} /><Status suspended={!!user.suspendedAt} /></div>
          <dl>
            <div><dt>Account email</dt><dd>{user.accountEmail || "No linked email"}</dd></div>
            <div><dt>Sign-in method</dt><dd>{user.firebaseUid ? "Firebase" : "Username only"}</dd></div>
            <div><dt>Joined</dt><dd>{formatDate(user.createdAt, true)}</dd></div>
            {user.suspendedAt && <div><dt>Suspended</dt><dd>{formatDate(user.suspendedAt, true)}</dd></div>}
          </dl>
          {await isAdminUid(user.firebaseUid) ? <p>Access for administrators is managed separately.</p> :
            <div className="actions">
              {user.suspendedAt ?
                <ChangeButton label="Reactivate user" change={{ action: "reactivate", id, version }}
                  description={`Allow @${user.username} to sign in again. Previous sessions will stay signed out.`} /> :
                <>
                  <ChangeButton label="Sign out everywhere" change={{ action: "signout", id, version }}
                    description={`End all family app sessions for @${user.username}. They can sign back in immediately.`} />
                  <ChangeButton label="Suspend user" danger change={{ action: "suspend", id, version }}
                    description={`Sign @${user.username} out and block family app access until reactivated. Their memberships and existing shares will remain in place.`} />
                </>}
            </div>}
        </section>
        <div className="stack">
          <section className="panel detail-block">
            <h2>Family memberships ({count})</h2>
            {user.familyMemberships.map(({ role, family }) =>
              <Link href={`/families/${family.id}`} className="item" key={family.id}>
                <FamilyName name={family.name} /><span>{role === "OWNER" ? "Owner" : "Member"}</span><ChevronRight size={16} />
              </Link>
            )}
            {!count && <p className="empty">This user hasn’t joined a family yet.</p>}
            <Pager path={`/users/${id}`} params={query} page={page} size={pageSize} total={count} />
          </section>
          <History id={id} />
        </div>
      </div>
    </Console>
  );
}
