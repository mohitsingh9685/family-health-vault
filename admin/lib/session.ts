import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { firebaseAuth, firebaseConfiguration, type FirebaseIdentity } from "@/lib/auth/firebase";
import { canAccess, type AdminPermission } from "./permissions";
import { prisma } from "@/lib/prisma";

const secure = process.env.NODE_ENV === "production";
const cookieName = secure ? "__Host-fhv-admin" : "fhv-admin-dev";
const cookieOptions = { httpOnly: true, sameSite: "strict", secure, path: "/" } as const;
const lifetime = 60 * 60;

export function isSuperAdminUid(uid: string | null) {
  return !!uid && !!process.env.ADMIN_FIREBASE_UIDS?.split(",").some((item) => item.trim() === uid);
}

export async function isAdminUid(uid: string | null) {
  if (!uid) return false;
  if (isSuperAdminUid(uid)) return true;
  const projectId = firebaseConfiguration().projectId;
  return !!await prisma.staffAdmin.findFirst({ where: { firebaseUid: uid, projectId }, select: { firebaseUid: true } });
}

export async function adminAccess(uid: string) {
  if (isSuperAdminUid(uid)) return { superAdmin: true, permissions: [] };
  const projectId = firebaseConfiguration().projectId;
  const staff = await prisma.staffAdmin.findFirst({
    where: { firebaseUid: uid, projectId, active: true }, select: { permissions: true },
  });
  return staff ? { superAdmin: false, permissions: staff.permissions } : null;
}

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

// Never let a local emulator identity authorize access to a remote database.
function databaseAllowed() {
  if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) return true;
  const url = new URL(process.env.DATABASE_URL!);
  return ["localhost", "127.0.0.1"].includes(url.hostname) && !url.searchParams.has("host");
}

export async function startSession(identity: FirebaseIdentity) {
  if (!databaseAllowed()) return false;
  const access = await adminAccess(identity.uid);
  if (!access || (access.superAdmin && !identity.verified)) return false;

  const jar = await cookies();
  const previous = jar.get(cookieName)?.value;
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  await prisma.$transaction([
    prisma.adminSession.deleteMany({
      where: { OR: [
        { expiresAt: { lte: new Date(now) } },
        ...(previous ? [{ tokenHash: digest(previous) }] : []),
      ] },
    }),
    prisma.adminSession.create({
      data: {
        tokenHash: digest(token),
        projectId: firebaseConfiguration().projectId,
        firebaseUid: identity.uid,
        authTime: new Date(identity.authTime * 1000),
        expiresAt: new Date(now + lifetime * 1000),
      },
    }),
  ]);
  jar.set(cookieName, token, { ...cookieOptions, maxAge: lifetime });
  return true;
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  if (token) await prisma.adminSession.deleteMany({ where: { tokenHash: digest(token) } });
  jar.set(cookieName, "", { ...cookieOptions, maxAge: 0 });
}

export async function currentAdmin() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!databaseAllowed() || !token || !/^[a-f0-9]{64}$/.test(token)) return null;

  const session = await prisma.adminSession.findUnique({ where: { tokenHash: digest(token) } });
  if (!session || session.expiresAt.getTime() <= Date.now() ||
      session.projectId !== firebaseConfiguration().projectId) return null;

  // Recheck provider status and revocation on each protected request.
  try {
    const access = await adminAccess(session.firebaseUid);
    if (!access) return null;
    const account = await firebaseAuth().getUser(session.firebaseUid);
    const validAfter = Date.parse(account.tokensValidAfterTime ?? "");
    if (account.disabled || !account.email || (access.superAdmin && !account.emailVerified) ||
        !Number.isFinite(validAfter) || session.authTime.getTime() < validAfter) return null;
    return { ...access, uid: account.uid, email: account.email, expiresAt: session.expiresAt };
  } catch {
    return null;
  }
}

export async function requireAdmin(permission?: AdminPermission) {
  const admin = await currentAdmin();
  if (!admin) redirect("/signin");
  if (permission && !canAccess(admin, permission)) notFound();
  return admin;
}
