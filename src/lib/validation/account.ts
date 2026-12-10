import { z } from "zod";
import { passwordSchema } from "./password";

export const changePasswordSchema = z
  .object({
    currentPassword: passwordSchema(1),
    newPassword: passwordSchema(8),
  })
  .refine(
    ({ currentPassword, newPassword }) =>
      currentPassword !== newPassword,
    {
      message: "New password must be different from the current password",
      path: ["newPassword"],
    },
  );
