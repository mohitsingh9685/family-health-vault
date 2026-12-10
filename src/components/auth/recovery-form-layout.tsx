import Link from "next/link";
import type { ReactNode } from "react";

export const recoveryInputClass = "mt-2 w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-slate-950 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100 disabled:bg-slate-100";
export const recoveryButtonClass = "w-full rounded-lg bg-slate-950 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50";

export default function RecoveryFormLayout({ title, description, children }: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-[calc(100vh-73px)] items-center justify-center bg-slate-50 px-6 py-12 text-slate-950">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-teal-700">Family Health Vault</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight">{title}</h1>
          <p className="mt-2 text-slate-600">{description}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          {children}
          <p className="mt-6 text-center text-sm">
            <Link href="/signin" className="font-semibold text-teal-700 hover:text-teal-800">Back to sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export function RecoveryError({ message }: { message: string }) {
  return message ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p> : null;
}

export function RecoverySuccess({ message }: { message: string }) {
  return <p role="status" className="rounded-lg bg-teal-50 px-3 py-3 text-sm text-teal-800">{message}</p>;
}

export async function readRecoveryResponse(response: Response): Promise<{ error?: string; message?: string }> {
  const data: unknown = await response.json().catch(() => null);
  if (!data || typeof data !== "object") return {};
  return {
    error: "error" in data && typeof data.error === "string" ? data.error : undefined,
    message: "message" in data && typeof data.message === "string" ? data.message : undefined,
  };
}
