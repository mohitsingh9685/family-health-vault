import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { transaction } from "@/lib/transaction";
import { RequestError, logServerError } from "@/lib/http";
import { verifyPassword } from "@/lib/password";
import { rateLimitKey, reserveAttempt } from "./rate-limit";
import { firebaseAuth, firebaseConfiguration, firebaseCreateOrSignIn, firebasePasswordSignIn, firebaseSendPasswordReset, firebaseSendVerification, type FirebaseIdentity } from "./firebase";

async function emailBudget(email: string, purpose: string) {
  if (!(await reserveAttempt(rateLimitKey(`firebase-${purpose}`, email), 3, 15 * 60_000)) ||
      !(await reserveAttempt(rateLimitKey("firebase-mail-day", "all"), 90, 24 * 60 * 60_000))) {
    throw new RequestError("Too many email requests. Please try again later.", 429);
  }
}

async function ensureUnlinked(identity: FirebaseIdentity) {
  if (await prisma.staffAdmin.findUnique({ where: { firebaseUid: identity.uid }, select: { firebaseUid: true } })) {
    throw new RequestError("Use the admin site for this account.", 403);
  }
  if (await prisma.firebaseIdentityDeletion.findUnique({ where: { firebaseUid: identity.uid } })) {
    throw new RequestError("Account deletion is still being completed. Please try again later.", 409);
  }
  if (await prisma.user.findUnique({ where: { firebaseUid: identity.uid }, select: { id: true } })) {
    throw new RequestError("This email is already connected to an account. Sign in instead.", 409);
  }
}

export async function registerFirebaseAccount(username: string, email: string, password: string, checkVerification = false) {
  firebaseConfiguration();
  if (!checkVerification && await prisma.user.findUnique({ where: { username }, select: { id: true } })) {
    throw new RequestError("Username already taken", 409);
  }
  const identity = await (checkVerification ? firebasePasswordSignIn : firebaseCreateOrSignIn)(email, password);
  if (checkVerification && identity.verified) {
    const existing = await prisma.user.findUnique({ where: { firebaseUid: identity.uid }, select: { id: true, username: true } });
    if (existing?.username === username) return existing;
  }
  await ensureUnlinked(identity);
  if (!identity.verified) {
    if (!checkVerification) {
      await emailBudget(identity.email, "verification");
      await firebaseSendVerification(identity);
    }
    return { verificationRequired: true as const };
  }
  try {
    return await transaction(async (tx) => {
      if (await tx.firebaseIdentityDeletion.findUnique({ where: { firebaseUid: identity.uid } })) throw new RequestError("Account deletion is still being completed.", 409);
      return tx.user.create({
        data: { username, firebaseUid: identity.uid, accountEmail: identity.email, passwordHash: null },
        select: { id: true, username: true },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const nameTaken = await prisma.user.findUnique({ where: { username }, select: { id: true } });
      throw new RequestError(nameTaken ? "Username already taken" : "This email is already connected to an account. Sign in instead.", 409);
    }
    throw error;
  }
}

export async function connectFirebaseAccount(userId: string, email: string, currentPassword: string) {
  if (!(await reserveAttempt(rateLimitKey("connect-firebase", userId), 5, 15 * 60_000))) throw new RequestError("Too many attempts. Try again in 15 minutes.", 429);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.firebaseUid || !(await verifyPassword(currentPassword, user.passwordHash))) throw new RequestError("Current password is incorrect or email sign-in is already connected.");
  const identity = await firebaseCreateOrSignIn(email, currentPassword);
  await ensureUnlinked(identity);
  if (!identity.verified) {
    await emailBudget(identity.email, "verification");
    await firebaseSendVerification(identity);
    return { verificationRequired: true, message: "Verify the email we sent, then enter your current password and select Connect email again. Your existing account remains available." };
  }
  try {
    await transaction(async (tx) => {
      if (await tx.firebaseIdentityDeletion.findUnique({ where: { firebaseUid: identity.uid } })) throw new RequestError("Account deletion is still being completed.", 409);
      const changed = await tx.user.updateMany({
        where: { id: userId, firebaseUid: null, passwordHash: user.passwordHash, sessionVersion: user.sessionVersion },
        data: { firebaseUid: identity.uid, accountEmail: identity.email, passwordHash: null, sessionVersion: { increment: 1 }, recoveryEmail: null, recoveryEmailVerifiedAt: null },
      });
      if (changed.count !== 1) throw new RequestError("Your account changed. Sign in again before connecting email.", 409);
      await tx.accountRecoveryToken.deleteMany({ where: { userId } });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new RequestError("This email is already connected to an account.", 409);
    throw error;
  }
  return { connected: true, message: "Email connected. Sign in again with your username or email and the same password." };
}

export async function requestFirebaseReset(identifier: string) {
  firebaseConfiguration();
  if (!(await reserveAttempt(rateLimitKey("firebase-reset-request", identifier), 3, 15 * 60_000))) return;
  if (identifier.includes("@")) {
    const staff = await prisma.staffAdmin.findUnique({
      where: { projectId_email: { projectId: firebaseConfiguration().projectId, email: identifier } },
      select: { firebaseUid: true },
    });
    if (staff) return;
    // Also lets an email owner recover an unfinished Firebase registration.
    // Possession of that identity alone never links an existing vault account.
    try {
      await emailBudget(identifier, "reset");
      await firebaseSendPasswordReset(identifier);
    } catch (error) { logServerError("Firebase reset delivery unavailable", error); }
    return;
  }
  const user = await prisma.user.findUnique({
    where: { username: identifier },
    select: { firebaseUid: true },
  });
  if (!user?.firebaseUid) return;
  try {
    const account = await firebaseAuth().getUser(user.firebaseUid);
    if (!account.emailVerified || !account.email || account.disabled) return;
    await emailBudget(account.email.toLowerCase(), "reset");
    await firebaseSendPasswordReset(account.email);
  } catch (error) { logServerError("Firebase reset delivery unavailable", error); }
}

export async function processFirebaseIdentityDeletions() {
  const jobs = await prisma.firebaseIdentityDeletion.findMany({ where: { completedAt: null, availableAt: { lte: new Date() } }, take: 10, orderBy: { availableAt: "asc" } });
  let failed = 0;
  for (const job of jobs) {
    try {
      try { await firebaseAuth().deleteUser(job.firebaseUid); }
      catch (error) { if (!(error && typeof error === "object" && "code" in error && error.code === "auth/user-not-found")) throw error; }
      // Keep a UID-only tombstone so an in-flight pre-deletion token cannot
      // register a new vault after cleanup finishes. New registrations get a new UID.
      await prisma.firebaseIdentityDeletion.updateMany({ where: { firebaseUid: job.firebaseUid }, data: { completedAt: new Date() } });
    } catch {
      failed++;
      await prisma.firebaseIdentityDeletion.updateMany({ where: { firebaseUid: job.firebaseUid }, data: { attempts: { increment: 1 }, availableAt: new Date(Date.now() + 60_000 * Math.min(60, 2 ** Math.min(job.attempts, 6))) } });
    }
  }
  return { processed: jobs.length, failed };
}
