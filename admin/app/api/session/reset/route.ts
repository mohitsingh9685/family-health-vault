import { z } from "zod";
import { firebaseAuth, firebaseSendPasswordReset } from "@/lib/auth/firebase";
import { rateLimitResponse, reservePublicRequest } from "@/lib/auth/public-rate-limit";
import { rateLimitKey, reserveAttempt } from "@/lib/auth/rate-limit";
import { logServerError, readJson, RequestError } from "@/lib/http";
import { accountEmailSchema } from "@/lib/validation/identity";
import { sameOrigin } from "../../../../lib/origin";
import { isSuperAdminUid } from "../../../../lib/session";

const input = z.strictObject({ email: accountEmailSchema });
const message = "If that address has an approved admin account, a reset link will arrive shortly.";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  try {
    if (!await reservePublicRequest("admin-password-reset", request, 30, 10)) return rateLimitResponse();
    const parsed = input.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError("Enter a valid email address.");
    const { email } = parsed.data;
    if (!await reserveAttempt(rateLimitKey("admin-password-reset", email), 3, 15 * 60_000)) {
      return rateLimitResponse();
    }

    // Keep the response the same for unknown addresses, family users and administrators.
    const account = await firebaseAuth().getUserByEmail(email);
    if (isSuperAdminUid(account.uid) && !account.disabled && account.providerData.some(p => p.providerId === "password")) {
      await firebaseSendPasswordReset(email);
    }
  } catch (error) {
    if (error instanceof RequestError) return Response.json({ error: error.message }, { status: error.status });
    if (!(error && typeof error === "object" && "code" in error && error.code === "auth/user-not-found")) {
      logServerError("admin.password-reset", error);
    }
  }
  return Response.json({ message });
}
