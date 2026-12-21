import Link from "next/link";
import { canAccess, type AdminAccess } from "../lib/permissions";
import { ShieldCheck, Receipt, Layers, Database, HeartPulse, House, LayoutDashboard, UsersRound, ChevronDown } from "lucide-react";
import { formatDate, userName, type Query } from "../lib/directory";
import { SessionControls } from "./session-controls";
import { Refresh } from "./controls";

const sections = [
  { name: "Overview", permission: "overview", path: "/", Icon: LayoutDashboard },
  { name: "Families", permission: "families", path: "/families", Icon: House },
  { name: "Plans", permission: "plans", path: "/plans", Icon: Layers },
  { name: "Billing", permission: "billing", path: "/billing", Icon: Receipt },
  { name: "Users", permission: "users", path: "/users", Icon: UsersRound },
  { name: "Admins", permission: "admins", path: "/admins", Icon: ShieldCheck },
] as const;

type ConsoleProps = {
  section: typeof sections[number]["name"];
  admin: AdminAccess & { email: string; expiresAt: Date };
  children: React.ReactNode;
};

export function Console({ section, admin, children }: ConsoleProps) {
  const local = ["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL!).hostname);
  return (
    <div className="console">
      <div className="mast">
        <div className="frame navigation">
          <Link href="/" className="wordmark">
            <HeartPulse size={29} aria-hidden /> Family Health Vault <span>Admin</span>
          </Link>
          <nav aria-label="Admin">
            {sections.filter(({ permission }) => canAccess(admin, permission)).map(({ name, path, Icon }) => (
              <Link key={path} href={path} aria-current={section === name ? "page" : undefined}>
                <Icon size={18} aria-hidden />{name}
              </Link>
            ))}
          </nav>
          <details className="account">
            <summary aria-label="Admin account">
              <span>{admin.email[0].toUpperCase()}</span><ChevronDown size={16} />
            </summary>
            <div className="profile-menu">
              <strong>{admin.email}</strong>
              <p>{admin.superAdmin ? "Super admin" : "Staff admin"}</p>
              <p>Session ends {formatDate(admin.expiresAt, true)}</p>
              <SessionControls expiresAt={admin.expiresAt.getTime()} />
            </div>
          </details>
        </div>
      </div>
      <main className="frame content">
        <div className="page-top">
          <div>
            <p className="console-date">{new Date().toLocaleDateString("en-IN", {
              weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata",
            })}</p>
            <h1>{section === "Overview" ? "Vault overview" : section}</h1>
          </div>
          <div className="source">
            {local && <span><Database size={15} />Local database</span>}
            {section === "Overview" && canAccess(admin, "families") &&
              <Link className="console-action" href="/families">Manage families</Link>}
            <Refresh />
          </div>
        </div>
        {children}
      </main>
    </div>
  );
}

export function Person({ user }: { user: { username: string; profile: { name: string } | null } }) {
  const name = userName(user);
  const letters = (user.profile?.name || user.username).trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("");
  return (
    <span className="person">
      <span aria-hidden className={`avatar hue-${user.username.charCodeAt(0) % 4}`}>{letters.toUpperCase()}</span>
      <span className="truncate"><strong>{name}</strong>{user.profile?.name && <small>@{user.username}</small>}</span>
    </span>
  );
}

export function FamilyName({ name, plan }: { name: string; plan?: string }) {
  return (
    <span className="person"><span className="family-icon"><House size={18} /></span>
      <span className="truncate"><strong>{name}</strong>{plan && <small>{plan} plan</small>}</span>
    </span>
  );
}

export function Status({ suspended }: { suspended: boolean }) {
  return <span className={suspended ? "status paused" : "status"}>{suspended ? "Suspended" : "Active"}</span>;
}

export function Pager({ path, params, page, size, total, param = "page" }: {
  path: string; params: Query; page: number; size: number; total: number; param?: string;
}) {
  if (total <= size && page === 1) return null;
  function href(n: number) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (typeof value === "string") query.set(key, value);
    query.set(param, String(n));
    return path + "?" + query.toString();
  }
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="pager">
      <span>{page > pages ? "Page unavailable" : `Page ${page} of ${pages}`}</span>
      {page > 1 && <Link href={href(Math.min(pages, page - 1))}>Previous</Link>}
      {page < pages && <Link href={href(page + 1)}>Next</Link>}
    </div>
  );
}
