import { z } from "zod";
import { passwordSchema } from "./password";
import { usernameSchema } from "./username";
import { identifierSchema } from "./identity";

export const signupSchema = z.object({
  username: usernameSchema,
  password: passwordSchema(8),
});

export const loginSchema = z.object({
  username: identifierSchema,
  password: passwordSchema(1),
});
