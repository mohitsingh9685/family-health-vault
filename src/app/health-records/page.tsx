import ListPagination from "@/components/ui/list-pagination";
import { MedicalRecordType } from "@/generated/prisma/enums";
import { listPageSize, parseListPage } from "@/lib/list-pagination";
import type { Prisma } from "@/generated/prisma/client";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import AppNavigation from "@/components/layout/app-navigation";
import HealthRecordsWorkspace from "@/components/health-records/health-records-workspace";
import { prisma } from "@/lib/prisma";

export default async function HealthRecordsPage({
  searchParams,
}: {
  searchParams: Promise<{
    familyId?: string | string[];
    member?: string;
    type?: string;
    sort?: string;
    page?: string | string[];
  }>;
}) {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/signin");
  }

  const userId = session.user.id;
  const { familyId, member, type, sort, page: pageParam } = await searchParams;
  const memberships = await prisma.familyMember.findMany({
    where: { userId },
    include: {
      family: {
        include: {
          _count: {
            select: { members: true },
          },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  if (memberships.length === 0) {
    redirect("/onboarding");
  }

  const membership = familyId
    ? memberships.find((item) => item.familyId === familyId)
    : memberships[0];

  if (!membership) {
    redirect(
      `/health-records?familyId=${encodeURIComponent(memberships[0].familyId)}`,
    );
  }

  const page = parseListPage(pageParam);
  const selectedMember = typeof member === "string" ? member : "all";
  const selectedType = Object.values(MedicalRecordType).find((value) => value === type);
  const sortOrder = sort === "oldest" ? "oldest" : "newest";
  const selectedFamilyId = membership.familyId;
  const familyAccess = { members: { some: { userId } } };
  const recordScope: Prisma.MedicalRecordWhereInput = {
    uploadStatus: "UPLOADED",
    OR: [
      { userId },
      { accesses: { some: { familyId: membership.familyId, family: familyAccess } } },
    ],
  };
  const [familyMembers, medicalRecords, recordGroups] = await Promise.all([
    prisma.familyMember.findMany({
      where: { familyId: membership.familyId, family: familyAccess },
      select: {
        userId: true,
        user: {
          select: {
            username: true,
            profile: {
              select: { name: true },
            },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.medicalRecord.findMany({
      where: {
        ...recordScope,
        userId: selectedMember === "all" ? undefined : selectedMember,
        type: selectedType,
      },
      skip: (page - 1) * listPageSize,
      take: listPageSize + 1,
      select: {
        id: true,
        title: true,
        type: true,
        description: true,
        processingStatus: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            username: true,
            profile: {
              select: { name: true },
            },
          },
        },
      },
      orderBy: [{ createdAt: sortOrder === "oldest" ? "asc" : "desc" }, { title: "asc" }, { id: "asc" }],
    }),
    prisma.medicalRecord.groupBy({ by: ["userId", "type"], where: recordScope, _count: { _all: true } }),
  ]);

  function pageHref(nextPage: number) {
    const query = new URLSearchParams({
      familyId: selectedFamilyId, member: selectedMember, type: selectedType ?? "all",
      sort: sortOrder, page: String(nextPage),
    });
    return `/health-records?${query}`;
  }

  const members = familyMembers.map((member) => ({
    userId: member.userId,
    name: member.user.profile?.name || member.user.username,
  }));
  const currentUserName =
    members.find((member) => member.userId === userId)?.name ||
    session.user.username ||
    "User";

  return (
    <div className="flex min-h-screen bg-slate-50">
      <AppNavigation
        familyId={membership.familyId}
        familyName={membership.family.name}
        familyRole={membership.role}
        memberCount={membership.family._count.members}
      />

      <HealthRecordsWorkspace
        familyId={membership.familyId}
        familyName={membership.family.name}
        userName={currentUserName}
        families={memberships.map((item) => ({
          id: item.familyId,
          name: item.family.name,
        }))}
        members={members}
        selectedMember={selectedMember}
        selectedType={selectedType ?? "all"}
        sortOrder={sortOrder}
        totalRecords={recordGroups.reduce((count, group) => count + group._count._all, 0)}
        membersWithRecords={new Set(recordGroups.map((group) => group.userId)).size}
        availableTypes={[...new Set(recordGroups.map((group) => group.type))].sort()}
        pagination={<ListPagination
          page={page}
          previous={page > 1 ? pageHref(page - 1) : undefined}
          next={medicalRecords.length > listPageSize ? pageHref(page + 1) : undefined}
        />}
        records={medicalRecords.slice(0, listPageSize).map((record) => ({
          id: record.id,
          title: record.title,
          type: record.type,
          description: record.description,
          processingStatus: record.processingStatus,
          createdAt: record.createdAt.toISOString(),
          owner: {
            userId: record.user.id,
            name:
              record.user.profile?.name || record.user.username,
          },
        }))}
      />
    </div>
  );
}
