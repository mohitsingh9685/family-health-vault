import { z } from "zod";
import { createFamilySchema } from "@/lib/validation/family";

const id = z.uuid();
const version = z.iso.datetime();
export const changeSchema = z.discriminatedUnion("action", [
  createFamilySchema.extend({ action: z.literal("rename"), id, version }).strict(),
  z.strictObject({ action: z.literal("transfer"), id, ownerId: id, memberId: id }),
  z.strictObject({ action: z.literal("revoke"), id, invitationId: id }),
  z.strictObject({ action: z.enum(["suspend", "reactivate", "signout"]), id, version }),
]);

export type Change = z.infer<typeof changeSchema>;
export const eventNames: Record<Change["action"], string> = {
  rename: "Family renamed",
  transfer: "Ownership transferred",
  revoke: "Invitation revoked",
  suspend: "Account suspended",
  reactivate: "Account reactivated",
  signout: "User signed out on all devices",
};
