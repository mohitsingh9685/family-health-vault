import { z } from "zod";
import { usernameSchema } from "./username";
import { passwordSchema } from "./password";

export const accountEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const identifierSchema = z.union([accountEmailSchema, usernameSchema]);
export const firebaseSignupSchema = z.object({ username: usernameSchema, email: accountEmailSchema, password: passwordSchema(8) });
export const connectIdentitySchema = z.object({ email: accountEmailSchema, currentPassword: passwordSchema(1) });
