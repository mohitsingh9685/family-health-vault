import { logServerError, requestErrorResponse } from "@/lib/http";
import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import {
  AuthorizationError,
  requireFamilyMember,
} from "@/lib/auth/authorization";

export async function DELETE(
  _request: Request,
  {
    params,
  }: {
    params: Promise<{
      familyId: string;
    }>;
  }
) {
  // [Auth.js → Leave Family API]
  // Only authenticated users can leave a family.
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }

  const { familyId } = await params;

  try {
    // [Authorization → Leave Family API]
    // Verify that the authenticated user belongs to this family.
    const membership = await requireFamilyMember(
      session.user.id,
      familyId
    );

    // [FamilyRole → Leave Family API]
    // The OWNER cannot leave because that would leave the family
    // without an owner.
    if (membership.role === "OWNER") {
      return NextResponse.json(
        {
          error:
            "The family owner cannot leave the family. Transfer ownership first.",
        },
        { status: 400 }
      );
    }

    // [Prisma Transaction → Family Access]
    // Remove this user's access to their medical data in this family,
    // then remove their family membership.
    //
    // Their actual medical records and measurements remain owned
    // by the user and are not deleted.
    await prisma.$transaction([
      prisma.medicalRecordAccess.deleteMany({
        where: {
          familyId,
          medicalRecord: {
            userId: session.user.id,
          },
        },
      }),

      prisma.healthMeasurementAccess.deleteMany({
        where: {
          familyId,
          measurement: {
            userId: session.user.id,
          },
        },
      }),

      prisma.familyMember.delete({
        where: {
          id: membership.id,
          role: "MEMBER",
        },
      }),
    ]);

    return NextResponse.json({
      message: "You have left the family successfully",
    });
  } catch (error) {
    const knownError = requestErrorResponse(error);
    if (knownError) return knownError;
    // [Authorization → Leave Family API]
    // Convert authorization failures into a safe response.
    if (error instanceof AuthorizationError) {
      return NextResponse.json(
        { error: "Forbidden" },
        { status: 403 }
      );
    }

    // [API → Error Handling]
    // Keep internal database errors on the server.
    logServerError("Failed to leave family:", error);

    return NextResponse.json(
      { error: "Failed to leave family" },
      { status: 500 }
    );
  }
}