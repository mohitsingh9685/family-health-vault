import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, test } from "node:test";

import { hashPassword, verifyPassword } from "../../src/lib/password";
import { prisma } from "../../src/lib/prisma";

const base = process.env.FHV_TEST_BASE_URL!;
const emailServer = process.env.FHV_TEST_EMAIL_SERVER!;
const emailKey = process.env.FHV_TEST_EMAIL_KEY!;
if (base !== "http://127.0.0.1:3101" || !new URL(process.env.DATABASE_URL!).pathname.startsWith("/fhv_test_") ||
    new URL(emailServer).hostname !== "127.0.0.1" || !emailKey) {
  throw new Error("Isolated local recovery test environment required");
}
after(() => prisma.$disconnect());

const originalPassword = "recovery-test-password-123";
const passwordHash = hashPassword(originalPassword);
type Purpose = "EMAIL_VERIFICATION" | "PASSWORD_RESET";
type CapturedEmail = { id: string; to: string | string[]; html?: string; text?: string };

class Browser {
  private cookies = new Map<string, string>();

  async request(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set("cookie", [...this.cookies].map(([key, value]) => `${key}=${value}`).join("; "));
    const response = await fetch(base + path, { ...init, headers, redirect: "manual" });
    for (const cookie of response.headers.getSetCookie()) {
      const part = cookie.split(";")[0];
      const separator = part.indexOf("=");
      this.cookies.set(part.slice(0, separator), part.slice(separator + 1));
    }
    return response;
  }

  json(path: string, body: unknown, method = "POST") {
    return this.request(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }

  async signIn(username: string, password = originalPassword) {
    const { csrfToken } = await (await this.request("/api/auth/csrf")).json();
    const response = await this.request("/api/auth/callback/credentials", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" },
      body: new URLSearchParams({ csrfToken, username, password, callbackUrl: base + "/home" }),
    });
    assert.equal(response.status, 200);
    assert.ok((await (await this.request("/api/auth/session")).json())?.user?.id, "The test account must sign in");
  }
}

async function capturedMessages(): Promise<CapturedEmail[]> {
  const response = await fetch(emailServer + "/messages", { headers: { "X-FHV-Test-Email-Key": emailKey } });
  assert.equal(response.status, 200);
  return (await response.json()).messages;
}

async function deliveryFailures(count: number) {
  const response = await fetch(emailServer + "/delivery-failures", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-FHV-Test-Email-Key": emailKey },
    body: JSON.stringify({ count }),
  });
  assert.equal(response.status, 200);
}

async function latestToken(email: string, purpose: Purpose) {
  const page = purpose === "EMAIL_VERIFICATION" ? "verify-recovery-email" : "reset-password";
  const messages = (await capturedMessages()).filter((message) => {
    const recipients = Array.isArray(message.to) ? message.to : [message.to];
    return recipients.includes(email) && `${message.text ?? ""} ${message.html ?? ""}`.includes("/" + page);
  });
  const message = messages.at(-1);
  assert.ok(message, "Expected recovery message must be captured locally");
  const content = `${message.text ?? ""} ${message.html ?? ""}`;
  const match = content.match(new RegExp(`http://127\\.0\\.0\\.1:3101/${page}#token=([A-Za-z0-9_-]{43})`));
  assert.ok(match, "Recovery email must use an application URL with a fragment token");
  return match[1];
}

async function fixture(username: string, legacyEmail?: string) {
  const user = await prisma.user.create({
    data: { username, legacyEmail, passwordHash: await passwordHash },
  });
  const browser = new Browser();
  await browser.signIn(username);
  return {
    user, browser,
    async dispose() {
      await deliveryFailures(0);
      // These accounts own no uploaded records; cascade cleanup cannot send to S3.
      await prisma.user.deleteMany({ where: { id: user.id } });
    },
  };
}
type Account = Awaited<ReturnType<typeof fixture>>;

function recoveryToken(userId: string, purpose: Purpose) {
  return prisma.accountRecoveryToken.findUnique({ where: { userId_purpose: { userId, purpose } } });
}

async function enroll(account: Account, email: string) {
  const response = await account.browser.json("/api/account/recovery-email", { email, currentPassword: originalPassword });
  assert.equal(response.status, 200, "Recovery email enrollment must succeed");
  return latestToken(email, "EMAIL_VERIFICATION");
}

async function verifiedAccountEmail(account: Account, email: string) {
  const token = await enroll(account, email);
  assert.equal((await new Browser().json("/api/auth/verify-recovery-email", { token })).status, 200);
  await account.browser.signIn(account.user.username);
}

async function forgot(username: string) {
  return new Browser().json("/api/auth/forgot-password", { username });
}

function tamper(token: string) {
  return (token[0] === "A" ? "B" : "A") + token.slice(1);
}

test("enrollment requires a password and explicit verification; legacy email and link-page visits never verify an account", { timeout: 180000 }, async () => {
  const account = await fixture("recovery_enrollment", "legacy-enrollment@example.test");
  const secondSession = new Browser();
  await secondSession.signIn(account.user.username);
  const email = "verified-enrollment@example.test";
  try {
    const initial = await (await account.browser.request("/api/account/recovery-email")).json();
    assert.equal(initial.configured, true);
    assert.equal(initial.recoveryEmail, null);
    assert.equal(initial.verifiedAt, null);
    assert.equal(initial.pendingEmail, null);
    const wrong = await account.browser.json("/api/account/recovery-email", { email, currentPassword: "incorrect-password" });
    assert.ok([400, 403].includes(wrong.status), "Wrong password must reject enrollment");
    assert.equal(await recoveryToken(account.user.id, "EMAIL_VERIFICATION"), null);

    const token = await enroll(account, email);
    const pending = await (await account.browser.request("/api/account/recovery-email")).json();
    assert.equal(pending.recoveryEmail, null);
    assert.equal(pending.verifiedAt, null);
    assert.equal(pending.pendingEmail, email);
    const stored = await recoveryToken(account.user.id, "EMAIL_VERIFICATION");
    assert.ok(stored);
    assert.ok(stored.tokenHash === createHash("sha256").update(token).digest("hex"), "Only the token hash may be stored");
    assert.ok(stored.tokenHash !== token, "Raw token must not be persisted");
    assert.equal(stored.sessionVersion, account.user.sessionVersion);
    assert.ok(stored.expiresAt.getTime() - stored.createdAt.getTime() <= 30 * 60 * 1000 + 1000);
    assert.ok(stored.expiresAt.getTime() > Date.now());

    for (let visit = 0; visit < 2; visit++) {
      assert.equal((await new Browser().request("/verify-recovery-email")).status, 200);
    }
    assert.equal((await new Browser().request("/api/auth/verify-recovery-email")).status, 405);
    assert.equal((await recoveryToken(account.user.id, "EMAIL_VERIFICATION"))?.id, stored.id);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: account.user.id } })).recoveryEmailVerifiedAt, null);

    assert.equal((await new Browser().json("/api/auth/verify-recovery-email", { token })).status, 200);
    assert.equal((await new Browser().json("/api/auth/verify-recovery-email", { token })).status, 400);
    assert.equal((await account.browser.request("/api/account/recovery-email")).status, 401);
    assert.equal((await secondSession.request("/api/account/recovery-email")).status, 401);
    const verified = await prisma.user.findUniqueOrThrow({ where: { id: account.user.id } });
    assert.equal(verified.recoveryEmail, email);
    assert.ok(verified.recoveryEmailVerifiedAt);
    assert.equal(await recoveryToken(account.user.id, "EMAIL_VERIFICATION"), null);
  } finally { await account.dispose(); }
});

test("forgot-password responses do not reveal accounts and delivery failures discard the undelivered token", { timeout: 180000 }, async () => {
  const account = await fixture("recovery_delivery", "legacy-delivery@example.test");
  const email = "recovery-delivery@example.test";
  try {
    const before = (await capturedMessages()).length;
    const unknown = await forgot("recovery_unknown_account");
    const noVerified = await forgot(account.user.username);
    assert.equal(unknown.status, 200);
    assert.equal(noVerified.status, 200);
    const generic = await unknown.json();
    assert.deepEqual(await noVerified.json(), generic);
    assert.equal((await capturedMessages()).length, before);
    assert.equal(await recoveryToken(account.user.id, "PASSWORD_RESET"), null);

    await verifiedAccountEmail(account, email);
    const known = await forgot(account.user.username);
    assert.equal(known.status, 200);
    assert.deepEqual(await known.json(), generic);
    const oldResetToken = await latestToken(email, "PASSWORD_RESET");
    assert.ok(await recoveryToken(account.user.id, "PASSWORD_RESET"));

    await deliveryFailures(1);
    const beforeFailure = (await capturedMessages()).length;
    const failed = await forgot(account.user.username);
    assert.equal(failed.status, 200);
    assert.deepEqual(await failed.json(), generic);
    assert.equal((await capturedMessages()).length, beforeFailure);
    assert.equal(await recoveryToken(account.user.id, "PASSWORD_RESET"), null);
    assert.equal((await new Browser().json("/api/auth/reset-password", { token: oldResetToken, newPassword: "new-recovery-password-123" })).status, 400);

    await deliveryFailures(1);
    const enrollmentFailure = await account.browser.json("/api/account/recovery-email", {
      email: "undelivered-replacement@example.test", currentPassword: originalPassword,
    });
    assert.equal(enrollmentFailure.status, 503);
    assert.equal(await recoveryToken(account.user.id, "EMAIL_VERIFICATION"), null);
    const preserved = await prisma.user.findUniqueOrThrow({ where: { id: account.user.id } });
    assert.equal(preserved.recoveryEmail, email);
    assert.ok(preserved.recoveryEmailVerifiedAt);
  } finally { await account.dispose(); }
});

test("password reset is single-use under a race, revokes every old session, and changes only the token's account", { timeout: 180000 }, async () => {
  const target = await fixture("recovery_reset_target");
  const other = await fixture("recovery_reset_other");
  const email = "reset-target@example.test";
  try {
    await verifiedAccountEmail(target, email);
    const secondSession = new Browser();
    await secondSession.signIn(target.user.username);
    const otherBefore = await prisma.user.findUniqueOrThrow({ where: { id: other.user.id } });
    assert.equal((await forgot(target.user.username)).status, 200);
    const token = await latestToken(email, "PASSWORD_RESET");
    const stored = await recoveryToken(target.user.id, "PASSWORD_RESET");
    assert.ok(stored);
    assert.ok(stored.tokenHash === createHash("sha256").update(token).digest("hex"));
    assert.ok(stored.expiresAt.getTime() - stored.createdAt.getTime() <= 15 * 60 * 1000 + 1000);
    for (let visit = 0; visit < 2; visit++) {
      assert.equal((await new Browser().request("/reset-password")).status, 200);
    }
    assert.equal((await new Browser().request("/api/auth/reset-password")).status, 405);
    assert.equal((await recoveryToken(target.user.id, "PASSWORD_RESET"))?.id, stored.id);

    const passwords = ["reset-winning-password-123", "reset-winning-password-456"];
    const responses = await Promise.all(passwords.map((newPassword) =>
      new Browser().json("/api/auth/reset-password", { token, newPassword })));
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 400]);
    const winningPassword = passwords[responses.findIndex((response) => response.status === 200)];
    assert.equal(await recoveryToken(target.user.id, "PASSWORD_RESET"), null);
    assert.equal((await new Browser().json("/api/auth/reset-password", { token, newPassword: "unused-new-password-123" })).status, 400);
    assert.equal((await target.browser.request("/api/account/recovery-email")).status, 401);
    assert.equal((await secondSession.request("/api/account/recovery-email")).status, 401);
    assert.equal((await other.browser.request("/api/account/recovery-email")).status, 200);
    const resetTarget = await prisma.user.findUniqueOrThrow({ where: { id: target.user.id } });
    assert.ok(await verifyPassword(winningPassword, resetTarget.passwordHash));
    assert.equal(await verifyPassword(originalPassword, resetTarget.passwordHash), false);
    const otherAfter = await prisma.user.findUniqueOrThrow({ where: { id: other.user.id } });
    assert.ok(otherAfter.passwordHash === otherBefore.passwordHash, "Another account's password must not change");
    assert.equal(otherAfter.sessionVersion, otherBefore.sessionVersion);
    await target.browser.signIn(target.user.username, winningPassword);
  } finally {
    await target.dispose();
    await other.dispose();
  }
});

test("expired, tampered, wrong-purpose, and stale-session-version tokens cannot verify email or reset a password", { timeout: 180000 }, async () => {
  const account = await fixture("recovery_invalid_tokens");
  const email = "invalid-tokens@example.test";
  try {
    const expiredVerification = await enroll(account, email);
    await prisma.accountRecoveryToken.updateMany({
      where: { userId: account.user.id, purpose: "EMAIL_VERIFICATION" }, data: { expiresAt: new Date(0) },
    });
    assert.equal((await new Browser().json("/api/auth/verify-recovery-email", { token: expiredVerification })).status, 400);
    const staleVerification = await enroll(account, email);
    assert.equal((await new Browser().json("/api/auth/verify-recovery-email", { token: tamper(staleVerification) })).status, 400);
    assert.equal((await new Browser().json("/api/auth/reset-password", { token: staleVerification, newPassword: "unused-password-123" })).status, 400);
    await prisma.user.update({ where: { id: account.user.id }, data: { sessionVersion: { increment: 1 } } });
    assert.equal((await new Browser().json("/api/auth/verify-recovery-email", { token: staleVerification })).status, 400);
    await account.browser.signIn(account.user.username);
    await verifiedAccountEmail(account, email);

    assert.equal((await forgot(account.user.username)).status, 200);
    const expiredReset = await latestToken(email, "PASSWORD_RESET");
    await prisma.accountRecoveryToken.updateMany({
      where: { userId: account.user.id, purpose: "PASSWORD_RESET" }, data: { expiresAt: new Date(0) },
    });
    assert.equal((await new Browser().json("/api/auth/reset-password", { token: expiredReset, newPassword: "unused-password-123" })).status, 400);
    assert.equal((await forgot(account.user.username)).status, 200);
    const staleReset = await latestToken(email, "PASSWORD_RESET");
    assert.equal((await new Browser().json("/api/auth/verify-recovery-email", { token: staleReset })).status, 400);
    assert.equal((await new Browser().json("/api/auth/reset-password", { token: tamper(staleReset), newPassword: "unused-password-123" })).status, 400);
    await prisma.user.update({ where: { id: account.user.id }, data: { sessionVersion: { increment: 1 } } });
    assert.equal((await new Browser().json("/api/auth/reset-password", { token: staleReset, newPassword: "unused-password-123" })).status, 400);
    assert.ok(await verifyPassword(originalPassword, (await prisma.user.findUniqueOrThrow({ where: { id: account.user.id } })).passwordHash));
  } finally { await account.dispose(); }
});

test("a verified replacement keeps the old address pending confirmation and changing or removing it invalidates outstanding links", { timeout: 180000 }, async () => {
  const account = await fixture("recovery_replacement");
  const firstEmail = "recovery-first@example.test";
  const secondEmail = "recovery-second@example.test";
  const thirdEmail = "recovery-third@example.test";
  try {
    await verifiedAccountEmail(account, firstEmail);
    assert.equal((await forgot(account.user.username)).status, 200);
    const firstReset = await latestToken(firstEmail, "PASSWORD_RESET");
    const replacement = await enroll(account, secondEmail);
    const pending = await (await account.browser.request("/api/account/recovery-email")).json();
    assert.equal(pending.recoveryEmail, firstEmail);
    assert.ok(pending.verifiedAt);
    assert.equal(pending.pendingEmail, secondEmail);
    assert.equal((await new Browser().json("/api/auth/verify-recovery-email", { token: replacement })).status, 200);
    assert.equal((await new Browser().json("/api/auth/reset-password", { token: firstReset, newPassword: "unused-password-123" })).status, 400);
    await account.browser.signIn(account.user.username);
    assert.equal((await forgot(account.user.username)).status, 200);
    const secondReset = await latestToken(secondEmail, "PASSWORD_RESET");
    const pendingThird = await enroll(account, thirdEmail);
    const wrongRemoval = await account.browser.json("/api/account/recovery-email", { currentPassword: "incorrect-password" }, "DELETE");
    assert.ok([400, 403].includes(wrongRemoval.status));
    assert.equal((await account.browser.json("/api/account/recovery-email", { currentPassword: originalPassword }, "DELETE")).status, 200);
    const removed = await prisma.user.findUniqueOrThrow({ where: { id: account.user.id } });
    assert.equal(removed.recoveryEmail, null);
    assert.equal(removed.recoveryEmailVerifiedAt, null);
    assert.equal(await prisma.accountRecoveryToken.count({ where: { userId: account.user.id } }), 0);
    assert.equal((await new Browser().json("/api/auth/verify-recovery-email", { token: pendingThird })).status, 400);
    assert.equal((await new Browser().json("/api/auth/reset-password", { token: secondReset, newPassword: "unused-password-123" })).status, 400);
    const before = (await capturedMessages()).length;
    assert.equal((await forgot(account.user.username)).status, 200);
    assert.equal((await capturedMessages()).length, before);
  } finally { await account.dispose(); }
});
