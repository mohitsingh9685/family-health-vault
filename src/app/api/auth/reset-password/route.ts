import { resetPassword } from "@/lib/auth/account-recovery";
import { rateLimitResponse, reservePublicRequest } from "@/lib/auth/public-rate-limit";
import { recoveryErrorResponse } from "@/lib/auth/recovery-response";
import { readJson, RequestError } from "@/lib/http";
import { resetPasswordSchema } from "@/lib/validation/account-recovery";

export async function POST(request: Request) {
  try {
    const result = resetPasswordSchema.safeParse(await readJson(request));
    if (!result.success) throw new RequestError(result.error.issues[0]?.message ?? "Invalid reset request.");
    if (!(await reservePublicRequest("reset-password", request, 300, 30))) return rateLimitResponse();
    await resetPassword(result.data.token, result.data.newPassword);
    return Response.json({ message: "Password reset. Sign in with your new password." });
  } catch (error) { return recoveryErrorResponse(error); }
}
