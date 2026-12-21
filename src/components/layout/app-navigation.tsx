"use client";

import styles from "./app-navigation.module.css";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  Home,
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
      name: "Family members",
      href: `/family/${familyId}`,
      activePath: "/family",
      icon: Users,
    },
    {
      name: "Health records",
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
      name: "Health trends",
      href: `/health-trends?familyId=${encodeURIComponent(familyId)}&range=30`,
      activePath: "/health-trends",
      icon: Activity,
    },
    {
      name: "Family plan",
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
    <>
    <details className={`${styles.menu} z-50 rounded-xl border border-slate-200 bg-white p-3 shadow-lg`}>
      <summary className="cursor-pointer px-3 py-2 font-semibold text-teal-800">Menu</summary>
      <nav aria-label="Mobile navigation" className="mt-2 flex flex-col gap-1">
        {navigation.map((item) => <Link key={item.href} href={item.href} className="rounded-lg px-3 py-2 text-sm text-slate-700">{item.name}</Link>)}
        <Link href="/family" className="px-3 py-2 text-sm text-slate-700">Switch family</Link>
        <button onClick={() => signOut({ callbackUrl: "/signin" })} className="px-3 py-2 text-left text-sm text-red-700">Log out</button>
      </nav>
    </details>
    <aside className={`${styles.sidebar} border-r border-slate-200 bg-white`}>
      {/* Application branding */}
      <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-100 font-bold text-teal-700">
          ♥
        </div>

        <span className="text-sm font-semibold text-slate-900">
          Family Health Vault
        </span>
      </div>

      {/* Main application navigation */}
      <nav className="space-y-1 p-3">
        {navigation.map((item) => {
          const Icon = item.icon;
          const active =
            item.activePath.length > 0 &&
            pathname.startsWith(item.activePath);

          return (
            <Link
              key={item.name}
              href={item.href}
              className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${
                active
                  ? "bg-teal-50 text-teal-700"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <Icon size={20} />
              {item.name}
            </Link>
          );
        })}
      </nav>

      {familyName && (
        <div className="m-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-100 text-sm font-bold text-teal-700">
              {familyName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">
                {familyName}
              </p>
              <p className="text-xs text-slate-500">
                {memberCount ?? 0} {(memberCount ?? 0) === 1 ? "member" : "members"}
                {familyRole ? ` · ${familyRole === "OWNER" ? "Owner" : "Member"}` : ""}
              </p>
            </div>
          </div>
          <Link
            href="/family"
            className="mt-3 inline-flex text-xs font-semibold text-teal-700 hover:text-teal-800"
          >
            Switch family ›
          </Link>
        </div>
      )}

      <div className="border-t border-slate-200 p-3">
        <button
          type="button"
          onClick={() => signOut({ callbackUrl: "/signin" })}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-red-50 hover:text-red-700"
        >
          <LogOut size={18} aria-hidden="true" />
          Log out
        </button>
      </div>
    </aside>
    </>
  );
}
