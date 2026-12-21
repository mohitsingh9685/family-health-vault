"use client";

import styles from "./app-navigation.module.css";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  HeartPulse, ChevronDown, Home,
  Users,
  FileText,
  CalendarDays,
  Activity,
  Settings,
  Layers, Receipt,
  LogOut,
} from "lucide-react";

type AppNavigationProps = {
  familyId: string;
  familyName?: string;
  familyRole?: "OWNER" | "MEMBER";
  memberCount?: number;
};

export default function AppNavigation({
  familyId,
  familyName,
  familyRole,
  memberCount,
}: AppNavigationProps) {
  const pathname = usePathname();
  const navigation = [
    {
      name: "Overview",
      href: `/home?familyId=${encodeURIComponent(familyId)}`,
      activePath: "/home",
      icon: Home,
    },
    {
      name: "Family",
      href: `/family/${familyId}`,
      activePath: "/family",
      icon: Users,
    },
    {
      name: "Records",
      href: `/health-records?familyId=${encodeURIComponent(familyId)}`,
      activePath: "/health-records",
      icon: FileText,
    },
    {
      name: "Appointments",
      href: `/appointments?familyId=${encodeURIComponent(familyId)}`,
      activePath: "/appointments",
      icon: CalendarDays,
    },
    {
      name: "Trends",
      href: `/health-trends?familyId=${encodeURIComponent(familyId)}&range=30`,
      activePath: "/health-trends",
      icon: Activity,
    },
    {
      name: "Plan",
      href: `/subscription?familyId=${encodeURIComponent(familyId)}`,
      activePath: "/subscription",
      icon: Layers,
    },
    ...(familyRole === "OWNER" ? [{
      name: "Billing", href: "/billing?familyId=" + encodeURIComponent(familyId),
      activePath: "/billing", icon: Receipt,
    }] : []),
    {
      name: "Settings",
      href: `/settings?familyId=${encodeURIComponent(familyId)}`,
      activePath: "/settings",
      icon: Settings,
    },
  ];

  return (
    <header className={styles.bar} data-vault-nav>
      <Link className={styles.logo} href={navigation[0].href}>
        <HeartPulse size={29} aria-hidden />Family Health Vault
      </Link>
      <nav aria-label="Main navigation">
        {navigation.map(({ name, href, activePath, icon: Icon }) => (
          <Link key={name} href={href} aria-current={pathname.startsWith(activePath) ? "page" : undefined}>
            <Icon size={16} aria-hidden />{name}
          </Link>
        ))}
      </nav>
      <details key={pathname}>
        <summary aria-label="Mobile navigation and family account">
          <span>{familyName?.charAt(0).toUpperCase() || "F"}</span><ChevronDown size={15} />
        </summary>
        <div className={styles.popover}>
          <strong>{familyName || "Family account"}</strong>
          <p>{memberCount} {memberCount === 1 ? "member" : "members"} · {familyRole === "OWNER" ? "Owner" : "Member"}</p>
          <Link href="/family"><Users size={16} /> Switch family</Link>
          <button onClick={() => signOut({ callbackUrl: "/signin" })}><LogOut size={16} />Log out</button>
        </div>
      </details>
    </header>
  );
}
