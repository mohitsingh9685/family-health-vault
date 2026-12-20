import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { firebaseAuth, firebaseConfiguration } from "@/lib/auth/firebase";
import { logServerError, readJson, RequestError, requestErrorResponse } from "@/lib/http";
import { transaction } from "@/lib/transaction";
import { accountEmailSchema } from "@/lib/validation/identity";
import { passwordSchema } from "@/lib/validation/password";
import { permissions, type Permission } from "../../../lib/permissions";
import { currentAdmin, isSuperAdminUid } from "../../../lib/session";
import { sameOrigin } from "../../../lib/origin";

const permissionKeys = Object.keys(permissions) as Permission[];
const grants = z.array(z.enum(permissionKeys)).max(permissionKeys.length);
const password = passwordSchema(12);
const change = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("create"), email: accountEmailSchema, password, permissions: grants }),
  z.strictObject({ action: z.literal("permissions"), uid: z.uuid(), permissions: grants }),
  z.strictObject({ action: z.literal("status"), uid: z.uuid(), active: z.boolean() }),
  z.strictObject({ action: z.literal("password"), uid: z.uuid(), password }),
]);

function firebaseCode(error: unknown) {
  return error && typeof error === "object" && "code" in error ? error.code : null;
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  try {
    const actor = await currentAdmin();
    if (!actor) return new Response(null, { status: 401 });
    if (!actor.superAdmin) return new Response(null, { status: 403 });

    const parsed = change.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError("Check the email, permissions and password. Passwords need at least 12 characters.");
    const action = parsed.data;
    const projectId = firebaseConfiguration().projectId;
    const provider = firebaseAuth();
    if (action.action === "create") {
      const uid = randomUUID();
      await provider.createUser({ uid, email: action.email, password: action.password });
      try {
        await prisma.$transaction([
          prisma.staffAdmin.create({ data: {
            firebaseUid: uid, projectId, email: action.email, permissions: [...new Set(action.permissions)],
          } }),
          prisma.adminEvent.create({ data: { actorUid: actor.uid, targetId: uid, action: "staff-create" } }),
        ]);
      } catch (error) {
        // Delete the Firebase account only after confirming the database did not commit.
        try {
          if (!await prisma.staffAdmin.findUnique({ where: { firebaseUid: uid } })) await provider.deleteUser(uid);
        } catch (cleanupError) {
          logServerError("admin.staff-cleanup", cleanupError);
        }
        throw error;
      }
    } else {
      const uid = action.uid;
      const where = { firebaseUid: uid, projectId };
      if (isSuperAdminUid(uid) || !await prisma.staffAdmin.findUnique({ where })) {
        throw new RequestError("Staff admin not found.", 404);
      }
      if (action.action === "password") {
        await provider.updateUser(uid, { password: action.password });
      }
      await transaction(async tx => {
        if (action.action === "permissions") {
          await tx.staffAdmin.update({ where, data: { permissions: [...new Set(action.permissions)] } });
        }
        if (action.action === "status") {
          await tx.staffAdmin.update({ where, data: { active: action.active } });
        }
        if (action.action === "status" || action.action === "password") {
          await tx.adminSession.deleteMany({ where });
        }
        await tx.adminEvent.create({ data: { actorUid: actor.uid, targetId: uid, action: "staff-" + action.action } });
      });
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    if (firebaseCode(error) === "auth/email-already-exists") {
      return Response.json({ error: "That email already has a Firebase account. Use a different address for this staff admin." }, { status: 409 });
    }
    const response = requestErrorResponse(error);
    if (response) return response;
    logServerError("admin.staff", error);
    return Response.json({ error: "Could not save the administrator. Try again." }, { status: 500 });
  }
}
