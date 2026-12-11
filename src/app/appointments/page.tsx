import ListPagination from "@/components/ui/list-pagination";
import { listPageSize, parseListPage } from "@/lib/list-pagination";
import type { Prisma } from "@/generated/prisma/client";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import AppointmentWorkspace from "@/components/appointments/appointment-workspace";
import AppNavigation from "@/components/layout/app-navigation";
import {
  formatAppointmentDate,
  formatAppointmentTime,
} from "@/lib/appointments";
import { prisma } from "@/lib/prisma";

export default async function AppointmentsPage({
  searchParams,
}: {
  searchParams: Promise<{
    familyId?: string;
    patient?: string;
    status?: string;
    sort?: string;
    page?: string | string[];
  }>;
}) {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/signin");
  }

  const userId = session.user.id;
  const currentTime = new Date().getTime();
  const { familyId, patient, status, sort, page: pageParam } = await searchParams;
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
      `/appointments?familyId=${encodeURIComponent(memberships[0].familyId)}`,
    );
  }

  const page = parseListPage(pageParam);
  const selectedPatient = typeof patient === "string" ? patient : "all";
  const selectedStatus = status === "UPCOMING" || status === "VISITED" || status === "PAST" ? status : "all";
  const sortOrder = sort === "latest" ? "latest" : "soonest";
  const now = new Date(currentTime);
  const appointmentScope = { familyId: membership.familyId, family: { members: { some: { userId } } } };
  const upcoming = { ...appointmentScope, status: "UPCOMING", appointmentDate: { gte: now } } satisfies Prisma.AppointmentWhereInput;
  const visited = { ...appointmentScope, status: "VISITED" } satisfies Prisma.AppointmentWhereInput;
  const statusFilter = {
    all: appointmentScope,
    UPCOMING: upcoming,
    VISITED: visited,
    PAST: { ...upcoming, appointmentDate: { lt: now } },
  }[selectedStatus];
  const [familyMembers, appointments, upcomingCount, visitedCount] = await Promise.all([
    prisma.familyMember.findMany({
      where: appointmentScope,
      include: {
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
      orderBy: { createdAt: "asc" },
    }),
    prisma.appointment.findMany({
      where: { ...statusFilter, patientId: selectedPatient === "all" ? undefined : selectedPatient },
      skip: (page - 1) * listPageSize,
      take: listPageSize + 1,
      include: {
        patient: {
          select: {
            id: true,
            username: true,
            profile: {
              select: { name: true },
            },
          },
        },
      },
      orderBy: [{ appointmentDate: sortOrder === "latest" ? "desc" : "asc" }, { id: "asc" }],
    }),
    prisma.appointment.count({ where: upcoming }),
    prisma.appointment.count({ where: visited }),
  ]);

  function pageHref(nextPage: number) {
    const query = new URLSearchParams({
      familyId: appointmentScope.familyId, patient: selectedPatient, status: selectedStatus,
      sort: sortOrder, page: String(nextPage),
    });
    return `/appointments?${query}`;
  }

  const members = familyMembers.map((member) => ({
    id: member.user.id,
    name: member.user.profile?.name || member.user.username,
  }));
  const currentUserName =
    members.find((member) => member.id === userId)?.name ||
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

      <AppointmentWorkspace
        currentTime={currentTime}
        familyId={membership.familyId}
        familyName={membership.family.name}
        currentUserId={userId}
        currentUserName={currentUserName}
        families={memberships.map((item) => ({
          id: item.familyId,
          name: item.family.name,
        }))}
        familyMembers={members}
        selectedPatient={selectedPatient}
        selectedStatus={selectedStatus}
        sortOrder={sortOrder}
        upcomingCount={upcomingCount}
        visitedCount={visitedCount}
        pagination={<ListPagination
          page={page}
          previous={page > 1 ? pageHref(page - 1) : undefined}
          next={appointments.length > listPageSize ? pageHref(page + 1) : undefined}
        />}
        appointments={appointments.slice(0, listPageSize).map((appointment) => ({
          id: appointment.id,
          canManage: appointment.createdById === userId || appointment.patientId === userId,
          hospitalName: appointment.hospitalName,
          hospitalAddress: appointment.hospitalAddress,
          doctorName: appointment.doctorName,
          status: appointment.status,
          timestamp: appointment.appointmentDate.toISOString(),
          dateLabel: formatAppointmentDate(
            appointment.appointmentDate,
            appointment.timeZone,
          ),
          timeLabel: formatAppointmentTime(
            appointment.appointmentDate,
            appointment.timeZone,
          ),
          patient: {
            id: appointment.patient.id,
            name:
              appointment.patient.profile?.name ||
              appointment.patient.username,
          },
        }))}
      />
    </div>
  );
}
