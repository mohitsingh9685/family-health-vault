import { EmailConfigurationError } from "@/lib/email";
import { logServerError, requestErrorResponse } from "@/lib/http";
import { FirebaseConfigurationError, FirebaseRequestError } from "./firebase";

export function recoveryErrorResponse(error: unknown) {
  if (error instanceof FirebaseConfigurationError) return Response.json({ error: "Email sign-in is not available yet. Please try again later." }, { status: 503 });
  if (error instanceof FirebaseRequestError) return Response.json({ error: error.code === "credentials" || error.code === "email_exists"
    ? "Unable to use this email with that password. If you already registered, verify your email or reset your password."
    : "Email authentication is temporarily unavailable. Please try again later." }, { status: error.code === "limited" ? 429 : error.code === "credentials" || error.code === "email_exists" ? 400 : 503 });
  if (error instanceof EmailConfigurationError) {
    return Response.json({ error: "Recovery email is not available yet. Please try again later." }, { status: 503 });
  }
  const knownError = requestErrorResponse(error);
  if (knownError) return knownError;
  logServerError("Account recovery request failed", error);
  return Response.json({ error: "Unable to complete this request. Please try again later." }, { status: 500 });
}
