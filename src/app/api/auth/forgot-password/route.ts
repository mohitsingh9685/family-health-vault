import { requestPasswordReset, RESET_REQUEST_MESSAGE } from "@/lib/auth/account-recovery";
import { rateLimitResponse, reservePublicRequest } from "@/lib/auth/public-rate-limit";
import { recoveryErrorResponse } from "@/lib/auth/recovery-response";
import { readJson, RequestError } from "@/lib/http";
import { forgotPasswordSchema } from "@/lib/validation/account-recovery";
import { firebaseEnabled } from "@/lib/auth/firebase";
import { requestFirebaseReset } from "@/lib/auth/firebase-accounts";
import { isEmailConfigured } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { identifierSchema } from "@/lib/validation/identity";

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    if (firebaseEnabled()) {
      const result = identifierSchema.safeParse(body && typeof body === "object" && "username" in body ? body.username : null);
      if (!result.success) throw new RequestError("Enter a valid username or email.");
      if (!(await reservePublicRequest("forgot-password", request, 60, 10))) return rateLimitResponse();
      const identifier = result.data;
      const legacyAccount = !identifier.includes("@") && await prisma.user.findUnique({
        where: { username: identifier },
        select: { firebaseUid: true, recoveryEmailVerifiedAt: true },
      });
      if (legacyAccount && !legacyAccount.firebaseUid && legacyAccount.recoveryEmailVerifiedAt) {
        if (isEmailConfigured()) await requestPasswordReset(identifier);
      } else {
        await requestFirebaseReset(identifier);
      }
      return Response.json({ message: "If this account supports email recovery, you will receive a password reset link shortly." });
    }
    const result = forgotPasswordSchema.safeParse(body);
    if (!result.success) throw new RequestError("Enter a valid username.");
    if (!(await reservePublicRequest("forgot-password", request, 60, 10))) return rateLimitResponse();
    await requestPasswordReset(result.data.username);
    return Response.json({ message: RESET_REQUEST_MESSAGE });
  } catch (error) { return recoveryErrorResponse(error); }
}
