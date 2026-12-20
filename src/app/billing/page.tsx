import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import AppNavigation from "@/components/layout/app-navigation";
import { Billing, type Query } from "@/components/billing/view";

export default async function BillingPage({ searchParams }: { searchParams: Promise<Query> }) {
  const userId = (await auth())?.user?.id;
  if (!userId) redirect("/signin");
  const query = await searchParams;
  const { familyId } = query;
  if (!familyId || typeof familyId !== "string") redirect("/family");
  const member = await prisma.familyMember.findUnique({
    where: { userId_familyId: { userId, familyId } },
    select: { role: true, family: { select: { name: true, _count: { select: { members: true } } } } },
  });
  if (member?.role !== "OWNER") redirect("/family");
  return <div className="flex min-h-screen">
    <AppNavigation familyId={familyId} familyName={member.family.name} familyRole={member.role} memberCount={member.family._count.members} />
    <div className="mx-auto w-full min-w-0 max-w-5xl px-5 py-9 pb-24 lg:px-10">
      <h1 className="mb-5 text-3xl font-semibold tracking-tight">Billing</h1>
      <Billing query={query} />
    </div>
  </div>;
}
