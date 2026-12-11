import { logServerError, RequestError, requestErrorResponse } from "@/lib/http";
import { after } from "next/server";
import { processStorageDeletions } from "@/lib/storage-cleanup";
import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { transaction } from "@/lib/transaction";
import { processFirebaseIdentityDeletions } from "@/lib/auth/firebase-accounts";

export async function DELETE() {
  // [Auth.js → Account API]
  // Only authenticated users can delete their account.
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 }
    );
  }

  const userId = session.user.id;

  try {
    await transaction(async (tx) => {
      const account = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { firebaseUid: true } });
      const owned = await tx.familyMember.count({ where: { userId, role: "OWNER" } });
      if (owned) throw new RequestError("Transfer ownership or delete your families before deleting your account.", 409);
      if (account.firebaseUid) await tx.firebaseIdentityDeletion.upsert({ where: { firebaseUid: account.firebaseUid }, create: { firebaseUid: account.firebaseUid }, update: {} });
      // [User → FamilyInvitation]
      // Remove invitations created by this user.
      await tx.familyInvitation.deleteMany({
        where: {
          invitedByUserId: userId,
        },
      });

      // [User → FamilyMember]
      // Remove the user's membership from every family.
      await tx.familyMember.deleteMany({
        where: {
          userId,
        },
      });

      // [User → Profile]
      // Profile has a cascading relation, but explicitly deleting it
      // keeps the account deletion flow clear.
      await tx.profile.deleteMany({
        where: {
          userId,
        },
      });

      // [Account → User]
      // Delete the authentication account last.
      await tx.user.delete({
        where: {
          id: userId,
        },
      });
    });

    after(() => processStorageDeletions().then(() => undefined));
    after(() => processFirebaseIdentityDeletions().then(() => undefined));

    // [Account API → Client]
    return NextResponse.json({
      message: "Account deleted successfully",
    });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    // [Account API → Error Handling]
    // Never expose internal database details.
    logServerError("Failed to delete account:", error);

    return NextResponse.json(
      { error: "Failed to delete account" },
      { status: 500 }
    );
  }
}
