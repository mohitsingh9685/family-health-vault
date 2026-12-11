import { z } from "zod";
import { passwordSchema } from "./password";
import { usernameSchema } from "./username";

export const recoveryEmailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const recoveryTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "This link is invalid or has expired. Request a new one.");

export const setRecoveryEmailSchema = z.object({
  email: recoveryEmailSchema,
  currentPassword: passwordSchema(1),
});
export const removeRecoveryEmailSchema = z.object({ currentPassword: passwordSchema(1) });
export const forgotPasswordSchema = z.object({ username: usernameSchema });
export const verifyRecoveryEmailSchema = z.object({ token: recoveryTokenSchema });
export const resetPasswordSchema = z.object({ token: recoveryTokenSchema, newPassword: passwordSchema(8) });
