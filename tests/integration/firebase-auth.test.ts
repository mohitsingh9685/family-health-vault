import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { prisma } from "../../src/lib/prisma";
import { firebaseAuth } from "../../src/lib/auth/firebase";
import { hashPassword } from "../../src/lib/password";

const base = process.env.FHV_TEST_BASE_URL!;
const emulator = "http://127.0.0.1:9099";
const project = "demo-family-health-vault";
if (base !== "http://127.0.0.1:3101" || !new URL(process.env.DATABASE_URL!).pathname.startsWith("/fhv_test_") ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" || process.env.FIREBASE_PROJECT_ID !== project) throw new Error("Isolated Firebase emulator test environment required");
const password = "firebase-test-password-123";
after(() => prisma.$disconnect());
beforeEach(() => prisma.loginRateLimit.deleteMany());

class Browser {
  cookies = new Map<string, string>();
  signInCode: string | null = null;
  async request(path: string, init: RequestInit = {}) {
    const response = await fetch(base + path, { ...init, redirect: "manual", headers: { ...init.headers, cookie: [...this.cookies].map(([key, value]) => `${key}=${value}`).join("; ") } });
    for (const cookie of response.headers.getSetCookie()) {
      const part = cookie.split(";")[0]; const at = part.indexOf("=");
      this.cookies.set(part.slice(0, at), part.slice(at + 1));
    }
    return response;
  }
  json(path: string, body: unknown, method = "POST") { return this.request(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  async signIn(identifier: string, secret = password) {
    const { csrfToken } = await (await this.request("/api/auth/csrf")).json();
    const response = await this.request("/api/auth/callback/credentials", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" }, body: new URLSearchParams({ csrfToken, username: identifier, password: secret, callbackUrl: base + "/home" }) });
    assert.equal(response.status, 200);
    this.signInCode = new URL((await response.json()).url).searchParams.get("code");
    return (await (await this.request("/api/auth/session")).json())?.user ?? null;
  }
}

async function emulatorRequest(operation: string, body: unknown) {
  return fetch(`${emulator}/identitytoolkit.googleapis.com/v1/accounts:${operation}?key=demo-api-key`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
async function lastCode(email: string, type: "VERIFY_EMAIL" | "PASSWORD_RESET") {
  const response = await fetch(`${emulator}/emulator/v1/projects/${project}/oobCodes`);
  assert.equal(response.status, 200);
  const data = await response.json();
  const code = data.oobCodes.filter((item: { email: string; requestType: string }) => item.email === email && item.requestType === type).at(-1)?.oobCode;
  assert.ok(code, "The emulator should capture an email action code");
  return code as string;
}
async function register(username: string) {
  const email = `${username}@example.test`;
  const identity = await firebaseAuth().createUser({ email, password, emailVerified: true });
  const browser = new Browser();
  assert.equal((await browser.json("/api/auth/signup", { username, email, password })).status, 201);
  const user = await browser.signIn(username);
  assert.ok(user?.id);
  return { browser, user, identity, email, username };
}

test("registration verifies email before creating a vault and supports either sign-in identifier", { timeout: 180000 }, async () => {
  const browser = new Browser(); const username = "firebase_new"; const email = "firebase-new@example.test";
  assert.equal((await browser.json("/api/auth/signup", { username, password })).status, 400);
  assert.equal((await browser.json("/api/auth/signup", { username, email, password })).status, 202);
  assert.equal(await prisma.user.findUnique({ where: { username } }), null);
  assert.equal(await browser.signIn(username), null);
  const code = await lastCode(email, "VERIFY_EMAIL");
  assert.equal((await browser.json("/api/auth/signup", { username, email, password, checkVerification: true })).status, 202);
  assert.equal(await lastCode(email, "VERIFY_EMAIL"), code);
  assert.equal((await emulatorRequest("update", { oobCode: code })).status, 200);
  assert.equal((await browser.json("/api/auth/signup", { username: "Firebase_New", email: email.toUpperCase(), password, checkVerification: true })).status, 201);
  assert.equal((await browser.json("/api/auth/signup", { username, email, password, checkVerification: true })).status, 201);
  const byName = await browser.signIn("FIREBASE_NEW");
  const byEmail = await new Browser().signIn(email.toUpperCase());
  assert.ok(byName?.id); assert.equal(byName.id, byEmail?.id);
  assert.equal("email" in byName, false); assert.equal("firebaseSession" in byName, false);
  const stored = await prisma.user.findUniqueOrThrow({ where: { id: byName.id } });
  assert.equal(stored.accountEmail, email); assert.equal(stored.passwordHash, null); assert.ok(stored.firebaseUid);
  assert.equal((await browser.json("/api/auth/signup", { username, email: "other@example.test", password })).status, 409);
  assert.equal((await browser.json("/api/auth/signup", { username: "different_name", email, password })).status, 409);
});

test("simultaneous registration keeps usernames unique and can resume after a collision", { timeout: 120000 }, async () => {
  const emails = ["firebase-race-a@example.test", "firebase-race-b@example.test"];
  await Promise.all(emails.map((email) => firebaseAuth().createUser({ email, password, emailVerified: true })));
  const responses = await Promise.all(emails.map((email, index) => new Browser().json("/api/auth/signup", { username: index ? "FIREBASE_RACE" : "firebase_race", email, password })));
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
  const loser = responses.findIndex((response) => response.status === 409);
  assert.equal((await new Browser().json("/api/auth/signup", { username: "firebase_race_retry", email: emails[loser], password })).status, 201);
  assert.equal(await prisma.user.count({ where: { username: "firebase_race" } }), 1);
});

test("Firebase password reset invalidates old passwords and all existing application sessions", { timeout: 180000 }, async () => {
  const account = await register("firebase_reset"); const second = new Browser();
  assert.ok(await second.signIn(account.email));
  const unknown = await new Browser().json("/api/auth/forgot-password", { username: "firebase_unknown" });
  const known = await new Browser().json("/api/auth/forgot-password", { username: account.username });
  assert.equal(known.status, 200); assert.deepEqual(await known.json(), await unknown.json());
  const code = await lastCode(account.email, "PASSWORD_RESET");
  // Firebase revocation timestamps use whole seconds.
  await delay(1100);
  const reset = await Promise.all([1, 2].map(() => emulatorRequest("resetPassword", { oobCode: code, newPassword: "firebase-reset-new-password" })));
  assert.deepEqual(reset.map((response) => response.status).sort(), [200, 400]);
  assert.equal((await account.browser.request("/api/account/email")).status, 401);
  assert.equal((await second.request("/api/account/email")).status, 401);
  assert.equal(await new Browser().signIn(account.username), null);
  assert.ok(await new Browser().signIn(account.email, "firebase-reset-new-password"));
  const user = await prisma.user.findUniqueOrThrow({ where: { id: account.user.id } });
  assert.equal(user.passwordHash, null);
});

test("existing account migration requires current password plus verified email and preserves data", { timeout: 180000 }, async () => {
  const user = await prisma.user.create({ data: { username: "firebase_legacy", legacyEmail: "do-not-trust@example.test", passwordHash: await hashPassword(password), profile: { create: { name: "Preserved profile" } } }, include: { profile: true } });
  const browser = new Browser(); assert.equal((await browser.signIn(user.username))?.id, user.id);
  const email = "firebase-migrate@example.test";
  assert.equal((await new Browser().json("/api/account/email", { email, currentPassword: password })).status, 401);
  assert.equal((await browser.json("/api/account/email", { email, currentPassword: "wrong-password" })).status, 400);
  assert.equal((await browser.json("/api/account/email", { email, currentPassword: password })).status, 202);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).firebaseUid, null);
  assert.equal((await emulatorRequest("update", { oobCode: await lastCode(email, "VERIFY_EMAIL") })).status, 200);
  assert.equal((await browser.json("/api/account/email", { email, currentPassword: password })).status, 200);
  assert.equal((await browser.request("/api/account/email")).status, 401);
  const migrated = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, include: { profile: true } });
  assert.equal(migrated.profile?.id, user.profile?.id); assert.equal(migrated.passwordHash, null);
  assert.equal(migrated.accountEmail, email); assert.equal(migrated.recoveryEmail, null);
  assert.equal((await new Browser().signIn(email))?.id, user.id);
  assert.equal(await prisma.user.count({ where: { username: user.username } }), 1);
});

test("an existing Firebase identity cannot be attached to a different vault account", { timeout: 120000 }, async () => {
  const account = await register("firebase_linked");
  const original = await prisma.user.create({ data: { username: "firebase_unlinked", passwordHash: await hashPassword(password) } });
  const browser = new Browser(); assert.ok(await browser.signIn(original.username));
  assert.equal((await browser.json("/api/account/email", { email: account.email, currentPassword: password })).status, 409);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: original.id } })).firebaseUid, null);
});

test("password changes and provider disablement revoke Firebase-backed sessions", { timeout: 120000 }, async () => {
  const account = await register("firebase_change");
  assert.equal((await account.browser.json("/api/account/password", { currentPassword: "wrong-password", newPassword: "firebase-changed-password" }, "PATCH")).status, 400);
  await delay(1100);
  assert.equal((await account.browser.json("/api/account/password", { currentPassword: password, newPassword: "firebase-changed-password" }, "PATCH")).status, 200);
  assert.equal((await account.browser.request("/api/account/email")).status, 401);
  assert.equal(await new Browser().signIn(account.email), null);
  const current = new Browser(); assert.ok(await current.signIn(account.username, "firebase-changed-password"));
  await firebaseAuth().updateUser(account.identity.uid, { disabled: true });
  assert.equal((await current.request("/api/account/email")).status, 401);
  assert.equal(await new Browser().signIn(account.username, "firebase-changed-password"), null);
});

test("account deletion removes the vault and queues durable Firebase identity cleanup", { timeout: 120000 }, async () => {
  const account = await register("firebase_delete");
  assert.equal((await account.browser.request("/api/account", { method: "DELETE" })).status, 200);
  assert.equal(await prisma.user.findUnique({ where: { id: account.user.id } }), null);
  assert.equal((await account.browser.request("/api/account/email")).status, 401);
  // after() executes the persisted job after the HTTP response.
  for (let attempt = 0; attempt < 20; attempt++) {
    if ((await prisma.firebaseIdentityDeletion.findUnique({ where: { firebaseUid: account.identity.uid } }))?.completedAt) break;
    await delay(100);
  }
  await assert.rejects(firebaseAuth().getUser(account.identity.uid), { code: "auth/user-not-found" });
  assert.ok((await prisma.firebaseIdentityDeletion.findUnique({ where: { firebaseUid: account.identity.uid } }))?.completedAt);
  // Even an administrator recreating a retired provider UID cannot accidentally
  // attach it to a new vault through registration.
  await firebaseAuth().createUser({ uid: account.identity.uid, email: account.email, password, emailVerified: true });
  assert.equal((await new Browser().json("/api/auth/signup", { username: "firebase_retired", email: account.email, password })).status, 409);
});

test("email and username aliases share the same account login attempt budget", { timeout: 120000 }, async () => {
  const account = await register("firebase_budget");
  for (let index = 0; index < 11; index++) {
    const browser = new Browser();
    assert.equal(await browser.signIn(index % 2 ? account.email : account.username, "incorrect-password"), null);
    assert.equal(browser.signInCode, index === 10 ? "rate_limited" : "credentials");
  }
});

test("Firebase mode preserves password reset for verified legacy accounts", async () => {
  const username = "legacy_recovery_fallback";
  const recoveryEmail = "legacy-recovery-fallback@example.test";
  const user = await prisma.user.create({
    data: { username, passwordHash: await hashPassword(password), recoveryEmail, recoveryEmailVerifiedAt: new Date() },
  });
  const response = await new Browser().json("/api/auth/forgot-password", { username });
  const unknown = await new Browser().json("/api/auth/forgot-password", { username: "legacy_recovery_unknown" });
  assert.equal(response.status, 200);
  assert.equal(unknown.status, 200);
  assert.deepEqual(await response.json(), await unknown.json());
  assert.equal(await prisma.accountRecoveryToken.count({ where: { userId: user.id, purpose: "PASSWORD_RESET" } }), 1);

  const captured = await fetch(process.env.FHV_TEST_EMAIL_SERVER + "/messages", {
    headers: { "X-FHV-Test-Email-Key": process.env.FHV_TEST_EMAIL_KEY! },
  });
  assert.equal(captured.status, 200);
  const { messages } = await captured.json();
  const message = messages.find((item: { to: string[] }) => item.to.includes(recoveryEmail));
  assert.ok(message);
  const link = new URL(message.text.match(/https?:\/\/\S+\/reset-password#token=\S+/)[0]);
  const token = new URLSearchParams(link.hash.slice(1)).get("token");
  const newPassword = "legacy-reset-password-456";
  assert.equal((await new Browser().json("/api/auth/reset-password", { token, newPassword })).status, 200);
  assert.ok(await new Browser().signIn(username, newPassword));
});

test("platform suspension blocks both Firebase aliases and invalidates active sessions", async () => {
  const account = await register("firebase_suspended");
  const where = { id: account.user.id };
  await prisma.user.update({ where, data: { suspendedAt: new Date(), sessionVersion: { increment: 1 } } });
  assert.equal((await account.browser.request("/api/health-measurements")).status, 401);
  assert.equal(await new Browser().signIn(account.username), null);
  assert.equal(await new Browser().signIn(account.email), null);
  await prisma.user.update({ where, data: { suspendedAt: null, sessionVersion: { increment: 1 } } });
  assert.ok(await new Browser().signIn(account.email));
  assert.equal((await account.browser.request("/api/health-measurements")).status, 401);
});
