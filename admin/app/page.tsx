import Link from "next/link";
import { canAccess } from "../lib/permissions";
import { ChevronRight, House, MailOpen, UserRoundMinus, UsersRound } from "lucide-react";
import { requireAdmin } from "../lib/session";
import { formatDate, userName } from "../lib/directory";
import { overview } from "../lib/overview";
import { Console, FamilyName, Person, Status } from "./console";
import { Growth } from "./growth";

export default async function Dashboard() {
  const admin = await requireAdmin();
  if (!canAccess(admin, "overview")) {
    return <Console admin={admin} section="Overview">
      <section className="panel detail-block">
        <p>Use the menu to open the sections assigned to your account.</p>
        {!admin.permissions.length && <p>Ask the super admin to grant you access to a section.</p>}
      </section>
    </Console>;
  }
  const data = await overview();
  const share = data.userTotal ? 100 * data.linked / data.userTotal : 0;
  const stats = [
    { label: "Total users", value: data.userTotal, Icon: UsersRound, href: "/users" },
    { label: "Families", value: data.familyTotal, Icon: House, href: "/families" },
    { label: "Pending invites", value: data.pending, Icon: MailOpen, href: "/families?filter=invites" },
    { label: "Suspended users", value: data.suspended, Icon: UserRoundMinus, href: "/users?filter=suspended" },
  ];

  return (
    <Console admin={admin} section="Overview">
      <div className="panel stats">
        {stats.map(({ label, value, Icon, href }) => (
          <Link key={href} href={href}>
            <span className="stat-icon"><Icon size={21} /></span>
            <span>{label}<strong>{value.toLocaleString("en-IN")}</strong></span>
            <ChevronRight size={16} />
          </Link>
        ))}
      </div>
      <div className="charts">
        <Growth history={data.history} daily={data.daily} />
        <section className="panel breakdown">
          <div className="panel-top"><h2>Sign-in methods</h2>
            <span className="stat-caption">{Math.round(share)}% linked</span>
          </div>
          <div className="ring-body">
            <div className="ring" aria-hidden style={{ background: data.userTotal
              ? `conic-gradient(var(--sea) ${share}%, var(--lilac) 0)` : "#e9eff2" }}>
              <div><strong>{data.userTotal}</strong>{data.userTotal === 1 ? "user" : "users"}</div>
            </div>
            <div className="legend">
              <Link href="/users?filter=linked"><i />Firebase<strong>{data.linked}</strong></Link>
              <Link href="/users?filter=legacy"><i />Username only<strong>{data.userTotal - data.linked}</strong></Link>
            </div>
          </div>
        </section>
      </div>
      <div className="recent">
        <section className="panel">
          <div className="panel-top"><h2>Recent users</h2><Link href="/users">View all users</Link></div>
          {data.users.map(user => (
            <Link key={user.id} href={`/users/${user.id}`} className="recent-row">
              <Person user={user} /><Status suspended={!!user.suspendedAt} />
              <span className="row-date">{formatDate(user.createdAt)}</span><ChevronRight size={16} />
            </Link>
          ))}
          {!data.users.length && <p className="empty">No accounts have been created yet.</p>}
        </section>
        <section className="panel">
          <div className="panel-top"><h2>Recent families</h2><Link href="/families">View all families</Link></div>
          {data.families.map(family => (
            <Link key={family.id} href={`/families/${family.id}`} className="recent-row">
              <span className="truncate"><FamilyName name={family.name} />
                <small className="owner">{family.members[0] ? "Owner • " + userName(family.members[0].user) : "No owner"}</small>
              </span>
              <span>{family._count.members} {family._count.members === 1 ? "member" : "members"}</span>
              <ChevronRight size={16} />
            </Link>
          ))}
          {!data.families.length && <p className="empty">No families have been created yet.</p>}
        </section>
      </div>
    </Console>
  );
}
