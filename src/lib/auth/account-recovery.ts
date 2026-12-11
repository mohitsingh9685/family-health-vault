import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { getEmailConfiguration, isEmailConfigured, sendAccountEmail } from "@/lib/email";
import { logServerError, RequestError } from "@/lib/http";
import { hashPassword, verifyPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { transaction } from "@/lib/transaction";
import { rateLimitKey, reserveAttempt } from "./rate-limit";

const MINUTE = 60_000;
const INVALID_LINK = "This link is invalid or has expired. Request a new one.";
export const RESET_REQUEST_MESSAGE = "If this account has a verified recovery email, you will receive a password reset link shortly.";

export function recoveryTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function emailLimit(name: string, fallback: number) {
  const value = process.env[name];
  if (value === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > 1_000_000) {
    throw new Error("Invalid email request budget");
  }
  return Number(value);
}

async function reserveEmailDelivery() {
  if (!(await reserveAttempt(rateLimitKey("account-email-second", "all"), emailLimit("EMAIL_PER_SECOND_LIMIT", 2), 1000)) ||
      !(await reserveAttempt(rateLimitKey("account-email-day", "all"), emailLimit("EMAIL_DAILY_LIMIT", 90), 24 * 60 * MINUTE))) {
    throw new RequestError("Email is temporarily busy. Please try again later.", 429);
  }
}

function newToken(userId: string, email: string, sessionVersion: number, purpose: "EMAIL_VERIFICATION" | "PASSWORD_RESET") {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    data: {
      id: randomUUID(), userId, email, sessionVersion, purpose,
      tokenHash: recoveryTokenHash(token),
      expiresAt: new Date(Date.now() + (purpose === "EMAIL_VERIFICATION" ? 30 : 15) * MINUTE),
    },
  };
}

function emailLink(origin: string, path: "/verify-recovery-email" | "/reset-password", token: string) {
  const url = new URL(path, origin);
  // Fragments are not sent to the web server, proxies, or HTTP access logs.
  url.hash = new URLSearchParams({ token }).toString();
  return url.toString();
}

async function passwordConfirmedAccount(userId: string, password: string) {
  if (!(await reserveAttempt(rateLimitKey("recovery-settings", userId), 5, 15 * MINUTE))) {
    throw new RequestError("Too many attempts. Please try again in 15 minutes.", 429);
  }
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    throw new RequestError("Current password is incorrect", 400);
  }
  return user;
}

export async function getRecoveryEmailStatus(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      recoveryEmail: true, recoveryEmailVerifiedAt: true, sessionVersion: true,
      recoveryTokens: { where: { purpose: "EMAIL_VERIFICATION", expiresAt: { gt: new Date() } }, select: { email: true, sessionVersion: true } },
    },
  });
  if (!user) throw new RequestError("Unauthorized", 401);
  return {
    recoveryEmail: user.recoveryEmail,
    verifiedAt: user.recoveryEmailVerifiedAt?.toISOString() ?? null,
    pendingEmail: user.recoveryTokens.find((token) => token.sessionVersion === user.sessionVersion)?.email ?? null,
    configured: isEmailConfigured(),
  };
}

export async function requestRecoveryEmail(userId: string, email: string, password: string) {
  const configuration = getEmailConfiguration();
  const user = await passwordConfirmedAccount(userId, password);
  if (user.recoveryEmail === email && user.recoveryEmailVerifiedAt) {
    return "This recovery email is already verified.";
  }
  await reserveEmailDelivery();
  const pending = newToken(userId, email, user.sessionVersion, "EMAIL_VERIFICATION");
  await transaction(async (tx) => {
    const current = await tx.user.findFirst({
      where: { id: userId, passwordHash: user.passwordHash, sessionVersion: user.sessionVersion }, select: { id: true },
    });
    if (!current) throw new RequestError("Your account changed. Sign in again before updating recovery.", 409);
    await tx.accountRecoveryToken.deleteMany({ where: { userId, purpose: "EMAIL_VERIFICATION" } });
    await tx.accountRecoveryToken.create({ data: pending.data });
  });
  try {
    await sendAccountEmail({
      to: email, username: user.username, kind: "verify-recovery-email",
      url: emailLink(configuration.appOrigin, "/verify-recovery-email", pending.token), messageId: pending.data.id,
    });
  } catch (error) {
    // Never invalidate a newer request if an earlier delivery failed late.
    await prisma.accountRecoveryToken.deleteMany({ where: { tokenHash: pending.data.tokenHash } });
    logServerError("Recovery email delivery failed", error);
    throw new RequestError("We could not send the verification email. Please try again later.", 503);
  }
  return "Check your inbox and verify your recovery email. The link expires in 30 minutes.";
}

export async function removeRecoveryEmail(userId: string, password: string) {
  const user = await passwordConfirmedAccount(userId, password);
  await transaction(async (tx) => {
    const changed = await tx.user.updateMany({
      where: { id: userId, passwordHash: user.passwordHash, sessionVersion: user.sessionVersion },
      data: { recoveryEmail: null, recoveryEmailVerifiedAt: null, sessionVersion: { increment: 1 } },
    });
    if (changed.count !== 1) throw new RequestError("Your account changed. Sign in again before updating recovery.", 409);
    await tx.accountRecoveryToken.deleteMany({ where: { userId } });
  });
}

export async function verifyRecoveryEmail(token: string) {
  try {
    await transaction(async (tx) => {
      const record = await tx.accountRecoveryToken.findFirst({
        where: { tokenHash: recoveryTokenHash(token), purpose: "EMAIL_VERIFICATION", expiresAt: { gt: new Date() } },
      });
      if (!record) throw new RequestError(INVALID_LINK);
      const changed = await tx.user.updateMany({
        where: { id: record.userId, sessionVersion: record.sessionVersion },
        data: { recoveryEmail: record.email, recoveryEmailVerifiedAt: new Date(), sessionVersion: { increment: 1 } },
      });
      if (changed.count !== 1) throw new RequestError(INVALID_LINK);
      await tx.accountRecoveryToken.deleteMany({ where: { userId: record.userId } });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new RequestError("This email cannot be used for recovery. Choose another email in account settings.", 409);
    }
    throw error;
  }
}

export async function requestPasswordReset(username: string) {
  // A missing provider configuration has the same response for every username.
  const configuration = getEmailConfiguration();
  if (!(await reserveAttempt(rateLimitKey("password-reset-request", username), 3, 15 * MINUTE))) return;
  const user = await prisma.user.findUnique({ where: { username } });
  if (!user?.recoveryEmail || !user.recoveryEmailVerifiedAt || user.firebaseUid) return;

  let pending: ReturnType<typeof newToken> | undefined;
  try {
    await reserveEmailDelivery();
    pending = newToken(user.id, user.recoveryEmail, user.sessionVersion, "PASSWORD_RESET");
    const data = pending.data;
    const issued = await transaction(async (tx) => {
      const current = await tx.user.findFirst({
        where: { id: user.id, firebaseUid: null, sessionVersion: user.sessionVersion, recoveryEmail: user.recoveryEmail, recoveryEmailVerifiedAt: { not: null } },
        select: { id: true },
      });
      if (!current) return false;
      await tx.accountRecoveryToken.deleteMany({ where: { userId: user.id, purpose: "PASSWORD_RESET" } });
      await tx.accountRecoveryToken.create({ data });
      return true;
    });
    if (!issued) return;
    await sendAccountEmail({
      to: user.recoveryEmail, username: user.username, kind: "reset-password",
      url: emailLink(configuration.appOrigin, "/reset-password", pending.token), messageId: pending.data.id,
    });
  } catch (error) {
    if (pending) {
      await prisma.accountRecoveryToken.deleteMany({ where: { tokenHash: pending.data.tokenHash } });
    }
    // Keep public responses identical for unknown/unverified accounts and
    // provider failures. Logs contain no address, token, or provider response.
    logServerError("Password reset delivery unavailable", error);
  }
}

export async function resetPassword(token: string, newPassword: string) {
  const tokenHash = recoveryTokenHash(token);
  const candidate = await prisma.accountRecoveryToken.findFirst({
    where: { tokenHash, purpose: "PASSWORD_RESET", expiresAt: { gt: new Date() } },
    include: { user: { select: { username: true, sessionVersion: true, recoveryEmail: true, recoveryEmailVerifiedAt: true } } },
  });
  if (!candidate || candidate.user.sessionVersion !== candidate.sessionVersion ||
      candidate.user.recoveryEmail !== candidate.email || !candidate.user.recoveryEmailVerifiedAt) {
    throw new RequestError(INVALID_LINK);
  }
  const passwordHash = await hashPassword(newPassword);
  await transaction(async (tx) => {
    const record = await tx.accountRecoveryToken.findFirst({
      where: { tokenHash, purpose: "PASSWORD_RESET", expiresAt: { gt: new Date() } },
    });
    if (!record) throw new RequestError(INVALID_LINK);
    const changed = await tx.user.updateMany({
      where: {
        id: record.userId, sessionVersion: record.sessionVersion,
        recoveryEmail: record.email, recoveryEmailVerifiedAt: { not: null },
      },
      data: { passwordHash, sessionVersion: { increment: 1 } },
    });
    if (changed.count !== 1) throw new RequestError(INVALID_LINK);
    await tx.accountRecoveryToken.deleteMany({ where: { userId: record.userId } });
    await tx.loginRateLimit.deleteMany({ where: { key: rateLimitKey("login", candidate.user.username) } });
  });
}

export async function pruneExpiredRecoveryTokens() {
  return prisma.accountRecoveryToken.deleteMany({ where: { expiresAt: { lte: new Date() } } });
}
