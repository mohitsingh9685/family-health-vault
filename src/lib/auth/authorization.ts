import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { z } from "zod";

// [Family API] Represents a genuine authorization failure.
export class AuthorizationError extends Error {
  constructor(message = "Forbidden") {
    super(message);
    this.name = "AuthorizationError";
  }
}

// [Family API] Checks whether the authenticated user belongs to the family.
export async function requireFamilyMember(
  userId: string,
  familyId: unknown,
  database: Prisma.TransactionClient = prisma,
) {
  const parsed = z.string().uuid().safeParse(familyId);
  if (!parsed.success) throw new AuthorizationError("A valid family ID is required");
  // [Prisma] Both userId and familyId must match the same membership.
  const membership = await database.familyMember.findFirst({
    where: {
      userId,
      familyId: parsed.data,
    },
  });

  if (!membership) {
    throw new AuthorizationError(
      "User is not a member of this family"
    );
  }

  return membership;
}

// [Family API] Checks whether the authenticated user owns the family.
export async function requireFamilyOwner(
  userId: string,
  familyId: unknown,
  database: Prisma.TransactionClient = prisma,
) {
  // [Family API] First verify membership, then verify ownership.
  const membership = await requireFamilyMember(userId, familyId, database);

  if (membership.role !== "OWNER") {
    throw new AuthorizationError(
      "Family owner access required"
    );
  }

  return membership;
}
