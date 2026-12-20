import { sameOrigin } from "../../../lib/origin";
import { z } from "zod";
import { firebasePasswordSignIn, FirebaseRequestError, firebaseSendVerification } from "@/lib/auth/firebase";
import { rateLimitResponse, reservePublicRequest } from "@/lib/auth/public-rate-limit";
import { rateLimitKey, reserveAttempt } from "@/lib/auth/rate-limit";
import { readJson, RequestError, logServerError } from "@/lib/http";
import { accountEmailSchema } from "@/lib/validation/identity";
import { adminAccess, endSession, startSession } from "../../../lib/session";

const credentials = z.object({ email: accountEmailSchema, password: z.string().min(1).max(4096) }).strict();

function error(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

const denied = "Check your email and password, or ask for admin access.";
const unavailable = "Admin sign-in is unavailable. Please try again later.";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return error("Invalid request origin.", 403);
  if (!process.env.ADMIN_FIREBASE_UIDS?.trim()) return error(unavailable, 503);

  try {
    if (!await reservePublicRequest("admin-login", request, 60, 10)) return rateLimitResponse();
    const result = credentials.safeParse(await readJson(request));
    if (!result.success) return error("Enter a valid email address and password.", 400);
    const { email, password } = result.data;
    if (!await reserveAttempt(rateLimitKey("admin-email", email), 5, 60_000)) return rateLimitResponse();

    const identity = await firebasePasswordSignIn(email, password);
    const access = await adminAccess(identity.uid);
    if (!access) return error(denied, 401);
    if (access.superAdmin && !identity.verified) {
      const key = rateLimitKey("admin-verify-email", email);
      if (await reserveAttempt(key, 2, 15 * 60_000)) {
        await firebaseSendVerification(identity);
      }
      return error("Verify your email using the link in your inbox, then sign in again.", 401);
    }
    if (!await startSession(identity)) return error(denied, 401);
    return new Response(null, { status: 204 });
  } catch (cause) {
    if (cause instanceof RequestError) return error(cause.message, cause.status);
    if (cause instanceof FirebaseRequestError) {
      if (cause.code === "limited") return rateLimitResponse();
      if (cause.code === "credentials") return error(denied, 401);
    }
    logServerError("admin.sign-in", cause);
    return error(unavailable, 503);
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return error("Invalid request origin.", 403);
  try {
    await endSession();
    return new Response(null, { status: 204 });
  } catch {
    return error("Could not sign out. Please try again.", 503);
  }
}
