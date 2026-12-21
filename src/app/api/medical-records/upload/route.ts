import { usage as familyUsage, mb } from "@/lib/plans";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/auth";
import { AuthorizationError, requireFamilyMember } from "@/lib/auth/authorization";
import { rateLimitKey, reserveAttempt } from "@/lib/auth/rate-limit";
import { logServerError, readJson, RequestError, requestErrorResponse } from "@/lib/http";
import { createUploadUrl, medicalStorageKey, StorageConfigurationError } from "@/lib/r2";
import { transaction } from "@/lib/transaction";
import { getUploadLimits } from "@/lib/upload-limits";
import { createMedicalRecordSchema } from "@/lib/validation/medical-record";

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const HOUR = 60 * 60 * 1000;
const prepareUploadSchema = createMedicalRecordSchema.extend({
  familyId: z.string().uuid(),
  fileName: z.string().trim().min(1, "File name is required").max(255),
  contentType: z.enum(["application/pdf", "image/jpeg", "image/png"]),
  fileSize: z.number().int().min(1).max(MAX_FILE_SIZE, "File size must not exceed 10 MB"),
});

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const result = prepareUploadSchema.safeParse(await readJson(request));
    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid upload data", details: result.error.flatten() },
        { status: 400 },
      );
    }
    const { familyId, fileName, contentType, fileSize, title, type, description } = result.data;
    const userId = session.user.id;
    const limits = getUploadLimits();

    // Invalid or unauthorized requests do not consume the user's upload budget.
    await requireFamilyMember(userId, familyId);
    if (!(await reserveAttempt(rateLimitKey("upload-prepare", userId), limits.uploadsPerHour, HOUR))) {
      return NextResponse.json(
        { error: "Too many upload attempts. Please try again in an hour." },
        { status: 429, headers: { "Retry-After": "3600" } },
      );
    }

    const medicalRecordId = crypto.randomUUID();
    const storageKey = medicalStorageKey(familyId, userId, medicalRecordId);
    // Presigning is local and happens before persistence, so a signing failure
    // cannot leave a reserved record. The URL is returned only after commit.
    const uploadUrl = await createUploadUrl(storageKey, contentType, fileSize);

    const medicalRecord = await transaction(async (tx) => {
      await requireFamilyMember(userId, familyId, tx);
      const usage = await tx.medicalRecord.aggregate({
        where: { userId },
        _count: { _all: true },
        _sum: { fileSize: true },
      });
      if (usage._count._all >= limits.recordCount) {
        throw new RequestError("Your report limit has been reached. Delete a report before uploading another.", 409);
      }
      const family = await familyUsage(tx, familyId);
      if (family.bytes + fileSize > family.plan.storageMB * mb) {
        throw new RequestError("Family storage limit reached. Free up space or upgrade the plan.", 409);
      }
      if (process.env.UPLOAD_STORAGE_LIMIT_MB && (usage._sum.fileSize ?? 0) + fileSize > limits.storageBytes) {
        throw new RequestError("Your report storage limit has been reached. Delete a report before uploading another.", 409);
      }

      // Pending files reserve both a record and their approved byte count.
      // Serializable retries prevent parallel requests exceeding either quota.
      return tx.medicalRecord.create({
        data: {
          id: medicalRecordId,
          createdAt: new Date(),
          userId,
          title,
          type,
          description,
          storageKey,
          fileName,
          mimeType: contentType,
          fileSize,
          accesses: { create: { familyId, accessLevel: "VIEWER" } },
        },
        select: { id: true },
      });
    });

    return NextResponse.json({ medicalRecordId: medicalRecord.id, uploadUrl }, { status: 201 });
  } catch (error) {
    if (error instanceof StorageConfigurationError) {
      return NextResponse.json({ error: "File storage setup is incomplete. Please contact the administrator." }, { status: 503 });
    }
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const knownError = requestErrorResponse(error);
    if (knownError) return knownError;
    logServerError("Failed to prepare medical record upload", error);
    return NextResponse.json({ error: "Failed to prepare medical record upload" }, { status: 500 });
  }
}
