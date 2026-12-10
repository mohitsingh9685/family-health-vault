import { z } from "zod";

export const usernameSchema = z.string().trim().toLowerCase()
  .min(3, "Username must have at least 3 characters")
  .max(30, "Username must have at most 30 characters")
  .regex(/^[a-z0-9][a-z0-9._]*[a-z0-9]$/, "Use letters, numbers, underscores or periods; start and end with a letter or number")
  .refine((value) => !value.includes(".."), "Username cannot contain consecutive periods");
