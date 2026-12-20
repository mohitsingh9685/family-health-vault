"use client";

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
          className="text-lg font-bold tracking-tight text-slate-950"
        >
          Family Health Vault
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
