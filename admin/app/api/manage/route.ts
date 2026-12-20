import { logServerError, readJson, RequestError, requestErrorResponse } from "@/lib/http";
import { transaction } from "@/lib/transaction";
import { changeSchema } from "../../../lib/changes";
import { canAccess } from "../../../lib/permissions";
import { sameOrigin } from "../../../lib/origin";
import { currentAdmin, isAdminUid } from "../../../lib/session";

function conflict(): never {
  throw new RequestError("This record has changed. Refresh the page and try again.", 409);
}

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Invalid request origin." }, { status: 403 });
  try {
    const admin = await currentAdmin();
    if (!admin) return Response.json({ error: "Sign in again." }, { status: 401 });
    const result = changeSchema.safeParse(await readJson(request));
    if (!result.success) throw new RequestError("Check the requested change and try again.");
    const change = result.data;
    const { id, action } = change;
    const permission = action === "rename" || action === "transfer" || action === "revoke" ? "families" : "users";
    if (!canAccess(admin, permission)) return new Response(null, { status: 403 });
    await transaction(async (tx) => {
      let relatedId: string | null = null;
      switch (change.action) {
        case "rename": {
          const changed = await tx.family.updateMany({
            where: { id, updatedAt: new Date(change.version) }, data: { name: change.name },
          });
          if (changed.count !== 1) conflict();
          break;
        }
        case "transfer": {
          // Both memberships must still be in this family and have the expected roles.
          const oldOwner = await tx.familyMember.updateMany({
            where: { familyId: id, id: change.ownerId, role: "OWNER" }, data: { role: "MEMBER" },
          });
          if (oldOwner.count !== 1) conflict();
          const newOwner = await tx.familyMember.updateMany({
            where: { familyId: id, id: change.memberId, role: "MEMBER", user: { suspendedAt: null } },
            data: { role: "OWNER" },
          });
          if (newOwner.count !== 1) conflict();
          await tx.familyInvitation.deleteMany({ where: { familyId: id, acceptedAt: null } });
          relatedId = change.memberId;
          break;
        }
        case "revoke": {
          const revoked = await tx.familyInvitation.deleteMany({
            where: { id: change.invitationId, familyId: id, acceptedAt: null, expiresAt: { gt: new Date() } },
          });
          if (revoked.count !== 1) conflict();
          relatedId = change.invitationId;
          break;
        }
        default: {
          const account = await tx.user.findUnique({ where: { id }, select: { firebaseUid: true } });
          if (!account) throw new RequestError("User not found.", 404);
          if (await isAdminUid(account.firebaseUid)) throw new RequestError("This account has administrator access.", 403);
          const changed = await tx.user.updateMany({
            where: {
              id, updatedAt: new Date(change.version), firebaseUid: account.firebaseUid,
              suspendedAt: action === "reactivate" ? { not: null } : null,
            },
            data: {
              sessionVersion: { increment: 1 },
              suspendedAt: action === "suspend" ? new Date() : null,
            },
          });
          if (changed.count !== 1) conflict();
        }
      }
      await tx.adminEvent.create({ data: { actorUid: admin.uid, action, targetId: id, relatedId } });
    });
    return new Response(null, { status: 204 });
  } catch (error) {
    const response = requestErrorResponse(error);
    if (response) return response;
    logServerError("admin.manage", error);
    return Response.json({ error: "Could not save this change. Try again." }, { status: 500 });
  }
}
