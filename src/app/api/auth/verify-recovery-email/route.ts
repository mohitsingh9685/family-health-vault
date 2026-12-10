import { verifyRecoveryEmail } from "@/lib/auth/account-recovery";
import { rateLimitResponse, reservePublicRequest } from "@/lib/auth/public-rate-limit";
import { recoveryErrorResponse } from "@/lib/auth/recovery-response";
import { readJson, RequestError } from "@/lib/http";
import { verifyRecoveryEmailSchema } from "@/lib/validation/account-recovery";

export async function POST(request: Request) {
  try {
    const result = verifyRecoveryEmailSchema.safeParse(await readJson(request));
    if (!result.success) throw new RequestError("This link is invalid or has expired. Request a new one.");
    if (!(await reservePublicRequest("verify-recovery-email", request, 300, 30))) return rateLimitResponse();
    await verifyRecoveryEmail(result.data.token);
    return Response.json({ message: "Recovery email verified. Sign in again to continue." });
  } catch (error) { return recoveryErrorResponse(error); }
}
