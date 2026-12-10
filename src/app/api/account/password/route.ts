import { logServerError, readJson, requestErrorResponse } from "@/lib/http";
import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { hashPassword, verifyPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { changePasswordSchema } from "@/lib/validation/account";
import { rateLimitKey, reserveAttempt } from "@/lib/auth/rate-limit";
import { transaction } from "@/lib/transaction";
import { firebaseAuth, firebaseChangePassword, firebasePasswordSignIn } from "@/lib/auth/firebase";
import { recoveryErrorResponse } from "@/lib/auth/recovery-response";

export async function PATCH(request: Request) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401 },
    );
  }

  try {
    const result = changePasswordSchema.safeParse(await readJson(request));

    if (!result.success) {
      return NextResponse.json(
        {
          error: result.error.issues[0]?.message ?? "Invalid password data",
          details: result.error.flatten(),
        },
        { status: 400 },
      );
    }

    if (!(await reserveAttempt(rateLimitKey("password-change", session.user.id), 5, 15 * 60 * 1000))) {
      return NextResponse.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
    }

    const user = await prisma.user.findUnique({
      where: {
        id: session.user.id,
      },
      select: {
        passwordHash: true,
        firebaseUid: true,
      },
    });

    if (user?.firebaseUid) {
      try {
        const providerUser = await firebaseAuth().getUser(user.firebaseUid);
        if (!providerUser.email || !providerUser.emailVerified || providerUser.disabled) return Response.json({ error: "Unable to verify your account." }, { status: 400 });
        const identity = await firebasePasswordSignIn(providerUser.email, result.data.currentPassword);
        if (identity.uid !== user.firebaseUid || !identity.verified) return Response.json({ error: "Current password is incorrect" }, { status: 400 });
        await firebaseChangePassword(identity, result.data.newPassword);
        await transaction(async (tx) => {
          await tx.user.updateMany({ where: { id: session.user.id, firebaseUid: identity.uid }, data: { sessionVersion: { increment: 1 } } });
          await tx.accountRecoveryToken.deleteMany({ where: { userId: session.user.id } });
        });
        return Response.json({ message: "Password changed successfully. Sign in again." });
      } catch (error) { return recoveryErrorResponse(error); }
    }

    if (
      !user ||
      !(await verifyPassword(
        result.data.currentPassword,
        user.passwordHash,
      ))
    ) {
      return NextResponse.json(
        { error: "Current password is incorrect" },
        { status: 400 },
      );
    }

    const passwordHash = await hashPassword(result.data.newPassword);

    const changed = await transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: { id: session.user.id, firebaseUid: null, passwordHash: user.passwordHash },
        data: { passwordHash, sessionVersion: { increment: 1 } },
      });
      if (updated.count === 1) {
        await tx.accountRecoveryToken.deleteMany({ where: { userId: session.user.id } });
      }
      return updated;
    });

    if (changed.count !== 1) {
      return NextResponse.json({ error: "Password changed in another session. Sign in again." }, { status: 409 });
    }

    return NextResponse.json({
      message: "Password changed successfully",
    });
  } catch (error) {
    const invalidRequest = requestErrorResponse(error);
    if (invalidRequest) return invalidRequest;
    logServerError("Password change failed:", error);

    return NextResponse.json(
      { error: "Unable to change password" },
      { status: 500 },
    );
  }
}
