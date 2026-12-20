import { checkSeat } from "@/lib/plans";
import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/auth";
import { AuthorizationError, requireFamilyOwner } from "@/lib/auth/authorization";
import { logServerError, readJson, requestErrorResponse } from "@/lib/http";
import { transaction } from "@/lib/transaction";

type InvitationRouteContext = {
  params: Promise<{ familyId: string }>;
};

const revokeInvitationSchema = z.object({ invitationId: z.string().uuid() });

export async function POST(
  _request: Request,
  { params }: InvitationRouteContext,
) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { familyId } = await params;
    const code = randomBytes(6).toString("hex").toUpperCase();
    const tokenHash = createHash("sha256").update(code).digest("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    // Ownership and the new invitation commit together. A concurrent transfer
    // either revokes this invitation or causes this transaction to retry.
    const invitation = await transaction(async (tx) => {
      await requireFamilyOwner(session.user.id, familyId, tx);
      await checkSeat(tx, familyId);
      return tx.familyInvitation.create({
        data: { familyId, invitedByUserId: session.user.id, tokenHash, expiresAt },
        select: { id: true, expiresAt: true, createdAt: true },
      });
    });

    return NextResponse.json({ invitation, code }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const knownError = requestErrorResponse(error);
    if (knownError) return knownError;
    logServerError("Failed to create invitation", error);
    return NextResponse.json({ error: "Failed to create invitation" }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  { params }: InvitationRouteContext,
) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { familyId } = await params;
    const result = revokeInvitationSchema.safeParse(await readJson(request));
    if (!result.success) {
      return NextResponse.json({ error: "Invalid invitation ID" }, { status: 400 });
    }

    const revoked = await transaction(async (tx) => {
      await requireFamilyOwner(session.user.id, familyId, tx);
      return tx.familyInvitation.deleteMany({
        where: {
          id: result.data.invitationId,
          familyId,
          acceptedAt: null,
          family: { members: { some: { userId: session.user.id, role: "OWNER" } } },
        },
      });
    });
    if (!revoked.count) {
      return NextResponse.json({ error: "Invitation not found or already used" }, { status: 404 });
    }
    return NextResponse.json({ message: "Invitation revoked successfully" });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const knownError = requestErrorResponse(error);
    if (knownError) return knownError;
    logServerError("Failed to revoke invitation", error);
    return NextResponse.json({ error: "Failed to revoke invitation" }, { status: 500 });
  }
}
