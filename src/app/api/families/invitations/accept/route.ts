import { checkSeat } from "@/lib/plans";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { logServerError, readJson, RequestError, requestErrorResponse } from "@/lib/http";
import { transaction } from "@/lib/transaction";
import { acceptFamilyInvitationSchema } from "@/lib/validation/family-invitation";

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const result = acceptFamilyInvitationSchema.safeParse(await readJson(request));
    if (!result.success) {
      return NextResponse.json({ error: "Invalid invitation code" }, { status: 400 });
    }

    const tokenHash = createHash("sha256").update(result.data.code).digest("hex");
    const membership = await transaction(async (tx) => {
      const invitation = await tx.familyInvitation.findUnique({ where: { tokenHash } });
      const now = new Date();
      if (!invitation || invitation.expiresAt <= now || invitation.acceptedAt) {
        throw new RequestError("Invalid or expired invitation code");
      }

      // A former owner's unused code cannot restore their access after removal.
      // Check inside the same transaction as claiming the code and joining.
      const issuer = await tx.familyMember.findUnique({
        where: {
          userId_familyId: {
            userId: invitation.invitedByUserId,
            familyId: invitation.familyId,
          },
        },
        select: { role: true },
      });
      if (issuer?.role !== "OWNER") {
        throw new RequestError("Invalid or expired invitation code");
      }

      const existingMembership = await tx.familyMember.findUnique({
        where: { userId_familyId: { userId: session.user.id, familyId: invitation.familyId } },
        select: { id: true },
      });
      if (existingMembership) throw new RequestError("You are already a member of this family", 409);

      await checkSeat(tx, invitation.familyId);
      const claimed = await tx.familyInvitation.updateMany({
        where: {
          id: invitation.id,
          acceptedAt: null,
          expiresAt: { gt: now },
          family: {
            members: { some: { userId: invitation.invitedByUserId, role: "OWNER" } },
          },
        },
        data: { acceptedAt: now },
      });
      if (claimed.count !== 1) throw new RequestError("Invalid or expired invitation code");

      return tx.familyMember.create({
        data: { userId: session.user.id, familyId: invitation.familyId, role: "MEMBER" },
        select: { id: true, familyId: true, role: true, createdAt: true },
      });
    });

    return NextResponse.json(membership, { status: 201 });
  } catch (error) {
    const knownError = requestErrorResponse(error);
    if (knownError) return knownError;
    logServerError("Failed to accept family invitation", error);
    return NextResponse.json({ error: "Failed to join family" }, { status: 500 });
  }
}
