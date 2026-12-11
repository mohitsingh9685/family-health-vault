import { logServerError, requestErrorResponse } from "@/lib/http";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

export async function POST() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Reports must use the upload flow so a successful creation has a real file.
  // Preserve older metadata-only rows, but do not create more unusable drafts.
  return NextResponse.json(
    { error: "Upload a report file using /api/medical-records/upload to create a medical record." },
    { status: 400 },
  );
}

export async function GET() {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const medicalRecords = await prisma.medicalRecord.findMany({
      where: {
        userId: session.user.id,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return NextResponse.json({ medicalRecords });
  } catch (error) {
    const invalidRequest = requestErrorResponse(error);
    if (invalidRequest) return invalidRequest;
    logServerError("Failed to fetch medical records:", error);

    return NextResponse.json(
      { error: "Failed to fetch medical records" },
      { status: 500 }
    );
  }
}
