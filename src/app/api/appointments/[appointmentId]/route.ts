import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { Prisma } from "@/generated/prisma/client";
import { logServerError, requestErrorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ appointmentId: string }> };

function authorizedAppointment(appointmentId: string, userId: string): Prisma.AppointmentWhereUniqueInput {
  return {
    id: appointmentId,
    family: { members: { some: { userId } } },
    OR: [{ createdById: userId }, { patientId: userId }],
  };
}

function appointmentError(error: unknown) {
  // The same response covers nonexistent records and records outside the user's access.
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
    return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
  }
  return requestErrorResponse(error);
}

export async function PATCH(_request: Request, { params }: RouteContext) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { appointmentId } = await params;
    // Authorize in the write itself instead of trusting an earlier lookup.
    const appointment = await prisma.appointment.update({
      where: authorizedAppointment(appointmentId, session.user.id),
      data: { status: "VISITED" },
    });
    return NextResponse.json({ appointment });
  } catch (error) {
    const knownError = appointmentError(error);
    if (knownError) return knownError;
    logServerError("Failed to mark appointment as visited", error);
    return NextResponse.json({ error: "Failed to update appointment" }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { appointmentId } = await params;
    await prisma.appointment.delete({
      where: authorizedAppointment(appointmentId, session.user.id),
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    const knownError = appointmentError(error);
    if (knownError) return knownError;
    logServerError("Failed to delete appointment", error);
    return NextResponse.json({ error: "Failed to delete appointment" }, { status: 500 });
  }
}
