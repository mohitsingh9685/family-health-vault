import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/auth";
import { AuthorizationError, requireFamilyMember } from "@/lib/auth/authorization";
import { logServerError, readJson, RequestError, requestErrorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { transaction } from "@/lib/transaction";

const createAppointmentSchema = z.object({
  familyId: z.string().uuid(),
  hospitalName: z.string().trim().min(1).max(200),
  patientId: z.string().uuid(),
  hospitalAddress: z.string().trim().max(500).optional(),
  doctorName: z.string().trim().max(200).optional(),
  appointmentDateTime: z.iso.datetime({ offset: true }),
  timeZone: z.string().trim().min(1).max(100),
});

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const result = z.string().uuid().safeParse(new URL(request.url).searchParams.get("familyId"));
    if (!result.success) return NextResponse.json({ error: "A valid familyId is required" }, { status: 400 });

    await requireFamilyMember(session.user.id, result.data);
    const appointments = await prisma.appointment.findMany({
      where: {
        familyId: result.data,
        family: { members: { some: { userId: session.user.id } } },
        status: "UPCOMING",
        appointmentDate: { gte: new Date() },
      },
      include: {
        patient: {
          select: { id: true, username: true, profile: { select: { name: true } } },
        },
      },
      orderBy: { appointmentDate: "asc" },
    });
    return NextResponse.json({ appointments });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const knownError = requestErrorResponse(error);
    if (knownError) return knownError;
    logServerError("Failed to fetch appointments", error);
    return NextResponse.json({ error: "Failed to fetch appointments" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const result = createAppointmentSchema.safeParse(await readJson(request));
    if (!result.success) {
      return NextResponse.json(
        { error: "Invalid appointment data", details: result.error.flatten() },
        { status: 400 },
      );
    }

    const {
      familyId, patientId, hospitalName, hospitalAddress, doctorName,
      appointmentDateTime, timeZone,
    } = result.data;

    try {
      new Intl.DateTimeFormat("en-US", { timeZone }).format();
    } catch {
      return NextResponse.json({ error: "Invalid appointment timezone" }, { status: 400 });
    }
    const appointmentDate = new Date(appointmentDateTime);

    const appointment = await transaction(async (tx) => {
      await requireFamilyMember(session.user.id, familyId, tx);
      const patient = await tx.familyMember.findUnique({
        where: { userId_familyId: { userId: patientId, familyId } },
        select: { id: true },
      });
      if (!patient) throw new RequestError("Patient is not a member of this family", 403);
      if (appointmentDate <= new Date()) throw new RequestError("Appointment must be in the future");

      // The patient-membership foreign key also prevents a concurrent departure
      // from leaving a new appointment visible to their former family.
      return tx.appointment.create({
        data: {
          familyId,
          createdById: session.user.id,
          patientId,
          hospitalName,
          hospitalAddress: hospitalAddress || null,
          doctorName: doctorName || null,
          appointmentDate,
          timeZone,
          status: "UPCOMING",
        },
      });
    });

    return NextResponse.json({ appointment }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const knownError = requestErrorResponse(error);
    if (knownError) return knownError;
    logServerError("Failed to create appointment", error);
    return NextResponse.json({ error: "Failed to create appointment" }, { status: 500 });
  }
}
