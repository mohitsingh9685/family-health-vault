"use client";

import { HeartPulse } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function SiteHeader() {
  const pathname = usePathname();

  if (
    pathname === "/billing" || pathname === "/subscription" ||
    pathname === "/home" ||
    pathname === "/health-trends" ||
    pathname === "/health-records" ||
    pathname === "/appointments" ||
    pathname === "/settings" ||
    pathname.startsWith("/family/")
  ) {
    return null;
  }

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
        <Link
          href="/"
          className="flex items-center gap-2 text-lg font-semibold tracking-tight text-slate-950"
        >
          <HeartPulse className="text-teal-700" size={28} aria-hidden /> Family Health Vault
        </Link>
        {(pathname === "/" || pathname === "/signup") && (
          <Link href="/signin" className="shrink-0 text-sm font-semibold text-teal-700 hover:text-teal-800">
            Sign in
          </Link>
        )}
      </div>
    </header>
  );
}
