import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { firebaseAuth } from "../../src/lib/auth/firebase";
import { prisma } from "../../src/lib/prisma";

const base = "http://127.0.0.1:3102";
if (process.env.FHV_TEST_BASE_URL !== base ||
    !new URL(process.env.DATABASE_URL!).pathname.startsWith("/fhv_test_") ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
    process.env.FIREBASE_PROJECT_ID !== "demo-family-health-vault") {
  throw new Error("Isolated admin test environment required");
}

const password = "only-for-the-emulator";
const email = "admin@example.test";
const uid = "test-platform-admin";
const owner = "owner-admin-test@example.test";
const unverified = "pending-admin@example.test";

before(async () => {
  const provider = firebaseAuth();
  await provider.createUser({ email, uid, password, emailVerified: true });
  await provider.createUser({ email: unverified, uid: "test-unverified-admin", password });
  const account = await provider.createUser({ email: owner, password, emailVerified: true });
  await prisma.user.create({
    data: {
      username: "family_owner", accountEmail: owner, firebaseUid: account.uid,
      familyMemberships: { create: { role: "OWNER", family: { create: { name: "Test family" } } } },
    },
  });
});
beforeEach(async () => {
  await prisma.loginRateLimit.deleteMany();
  await prisma.adminSession.deleteMany();
});
after(() => prisma.$disconnect());

function request(path: string, cookie = "", method = "GET", body?: unknown, origin = base) {
  return fetch(base + path, {
    redirect: "manual", method, headers: { origin, cookie, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function login(address = email, secret = password) {
  return request("/api/session", "", "POST", { email: address, password: secret });
}

async function signIn() {
  const result = await login();
  assert.equal(result.status, 204);
  const cookie = result.headers.get("set-cookie")!;
  assert.match(cookie, /^fhv-admin-dev=[a-f0-9]{64};/);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Strict/i);
  assert.match(cookie, /Max-Age=3600/i);
  return cookie.split(";")[0];
}

async function locked(cookie = "") {
  const response = await request("/", cookie);
  assert.equal(response.status, 307);
  assert.equal(new URL(response.headers.get("location")!, base).pathname, "/signin");
}

test("anonymous, family app, wrong password, owner and unverified users cannot open the console", async () => {
  await locked();
  await locked("authjs.session-token=family-session");
  await locked("fhv-admin-dev=" + "0".repeat(64));
  for (const result of [await login(email, "wrong"), await login(owner), await login(unverified)]) {
    assert.equal(result.status, 401);
    assert.equal(result.headers.get("set-cookie"), null);
  }
  assert.equal(await prisma.adminSession.count(), 0);
});

test("origin, body size, role injection and sign-in rate limits are enforced", async () => {
  const data = { email, password };
  for (const origin of ["http://127.0.0.1:3000", "null", ""]) {
    assert.equal((await request("/api/session", "", "POST", data, origin)).status, 403);
  }
  assert.equal((await request("/api/session", "", "POST", { ...data, role: "ADMIN" })).status, 400);
  assert.equal((await login(email, "x".repeat(17000))).status, 413);
  for (let i = 0; i < 5; i++) assert.equal((await login(owner, "wrong")).status, 401);
  assert.equal((await login(owner.toUpperCase())).status, 429);
});

test("admin session is opaque, server-guarded, no-store and invalid after logout", async () => {
  const cookie = await signIn();
  const session = await prisma.adminSession.findFirstOrThrow();
  assert.equal(session.tokenHash, createHash("sha256").update(cookie.split("=")[1]).digest("hex"));
  const consolePage = await request("/", cookie);
  assert.equal(consolePage.status, 200);
  assert.match(consolePage.headers.get("cache-control")!, /no-store/);
  assert.match(await consolePage.text(), /admin@example\.test/);
  assert.equal((await request("/signin", cookie)).status, 307);
  assert.equal((await request("/api/session", cookie, "DELETE", undefined, "http://127.0.0.1:3000")).status, 403);
  assert.equal((await request("/api/session", cookie, "DELETE")).status, 204);
  await locked(cookie);
  assert.equal(await prisma.adminSession.count(), 0);
});

test("session reads recheck expiry, project binding and the UID allowlist", async () => {
  const cookie = await signIn();
  const session = await prisma.adminSession.findFirstOrThrow();
  for (const change of [{ firebaseUid: "removed" }, { projectId: "different" }, { expiresAt: new Date(0) }]) {
    await prisma.adminSession.updateMany({ data: { ...session, ...change } });
    await locked(cookie);
  }
});

test("directories require an admin, filter actual users and omit private data", async () => {
  const user = await prisma.user.findUniqueOrThrow({ where: { username: "family_owner" } });
  const family = await prisma.family.findFirstOrThrow();
  await prisma.profile.create({ data: { userId: user.id, name: "Test Owner", phone: "PRIVATE_PHONE" } });
  await prisma.medicalRecord.create({ data: { userId: user.id, type: "OTHER", title: "PRIVATE_RECORD" } });
  const cookie = await signIn();
  for (const path of ["/users", "/families", "/users/" + user.id, "/families/" + family.id]) {
    assert.equal((await request(path)).status, 307);
    const page = await request(path, cookie);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /Test Owner/);
    assert.doesNotMatch(html, /PRIVATE_PHONE|PRIVATE_RECORD|passwordHash|sessionVersion|tokenHash/);
  }
  assert.match(await (await request("/users?q=FAMILY_OWNER", cookie)).text(), /Test Owner/);
  assert.match(await (await request("/families?q=test%20owner", cookie)).text(), /Test family/);
  assert.doesNotMatch(await (await request("/users?filter=suspended", cookie)).text(), /Test Owner/);
  assert.doesNotMatch(await (await request("/families?filter=invites", cookie)).text(), /Test family/);
  await prisma.user.createMany({ data: Array.from({ length: 16 }, (_, i) => ({ username: "page_" + i, passwordHash: "test" })) });
  const second = await (await request("/users?q=page_&page=2", cookie)).text();
  assert.match(second, /Previous/);
  assert.match(second, /@page_/);
});

test("management enforces identity, origin, admin protections and stale versions", async () => {
  const cookie = await signIn();
  const user = await prisma.user.create({ data: { username: "control_user", passwordHash: "test" } });
  const administrator = await prisma.user.create({ data: { username: "platform_admin", firebaseUid: uid, accountEmail: email } });
  const data = { action: "suspend", id: user.id, version: user.updatedAt.toISOString() };
  const patch = (body: unknown) => request("/api/manage", cookie, "PATCH", body);
  assert.equal((await request("/api/manage", "", "PATCH", data)).status, 401);
  assert.equal((await request("/api/manage", cookie, "PATCH", data, "http://127.0.0.1:3000")).status, 403);
  assert.equal((await patch({ ...data, actorUid: "other" })).status, 400);
  assert.equal((await patch({ ...data, id: administrator.id })).status, 403);
  assert.equal((await patch(data)).status, 204);
  assert.equal((await patch(data)).status, 409);
  const read = () => prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  const blocked = await read();
  assert.ok(blocked.suspendedAt);
  assert.equal(blocked.sessionVersion, 1);
  assert.equal((await patch({ ...data, action: "reactivate", version: blocked.updatedAt })).status, 204);
  const active = await read();
  assert.equal(active.suspendedAt, null);
  assert.equal((await patch({ ...data, action: "signout", version: active.updatedAt })).status, 204);
  assert.equal((await read()).sessionVersion, 3);
  assert.equal(await prisma.adminEvent.count({ where: { actorUid: uid, targetId: user.id } }), 3);
});

test("family edits, invitation revocation and ownership transfer are scoped and atomic", async () => {
  const cookie = await signIn();
  const family = await prisma.family.findFirstOrThrow({ include: { members: true } });
  const owner = family.members[0];
  const id = family.id;
  const patch = (body: object) => request("/api/manage", cookie, "PATCH", { id, ...body });
  const rename = { action: "rename", version: family.updatedAt, name: "Renamed" };
  assert.equal((await patch({ ...rename, name: "  " })).status, 400);
  assert.equal((await patch(rename)).status, 204);
  assert.equal((await patch(rename)).status, 409);
  const invite = (tokenHash: string) => prisma.familyInvitation.create({ data: {
    familyId: id, invitedByUserId: owner.userId, tokenHash, expiresAt: new Date(Date.now() + 60000),
  } });
  const first = await invite("invite-a");
  await invite("invite-b");
  assert.equal((await patch({ action: "revoke", invitationId: first.id })).status, 204);
  assert.equal((await patch({ action: "revoke", invitationId: first.id })).status, 409);
  const member = await prisma.familyMember.create({ data: {
    user: { create: { username: "new_owner", passwordHash: "test", suspendedAt: new Date() } },
    family: { connect: { id } },
  } });
  const transfer = { action: "transfer", ownerId: owner.id, memberId: member.id };
  assert.equal((await patch(transfer)).status, 409);
  assert.equal((await prisma.familyMember.findUniqueOrThrow({ where: { id: owner.id } })).role, "OWNER");
  assert.equal(await prisma.familyInvitation.count({ where: { familyId: id } }), 1);
  await prisma.user.update({ where: { id: member.userId }, data: { suspendedAt: null } });
  assert.equal((await patch(transfer)).status, 204);
  assert.equal((await patch(transfer)).status, 409);
  assert.equal(await prisma.familyInvitation.count({ where: { familyId: id } }), 0);
  const owners = await prisma.familyMember.findMany({ where: { familyId: id, role: "OWNER" } });
  assert.deepEqual(owners.map(m => m.id), [member.id]);
  assert.equal(await prisma.adminEvent.count({ where: { targetId: id } }), 3);
});

test("Firebase revocation ends an active admin session", async () => {
  const cookie = await signIn();
  await delay(1100);
  await firebaseAuth().revokeRefreshTokens(uid);
  await locked(cookie);
});

test("plan management requires an admin and rejects stale edits and hidden plans", async () => {
  const adminCookie = await signIn();
  const post = (body: object) => request("/api/plans", adminCookie, "POST", body);
  const fields = { name: "Custom", members: 20, price: 300, storageMB: 100, active: true, insights: true, exportIndex: false };
  assert.equal((await request("/api/plans", "", "POST", fields)).status, 401);
  assert.equal((await post({ ...fields, action: "create" })).status, 204);
  const plan = await prisma.plan.findUniqueOrThrow({ where: { name: "Custom" } });
  const family = await prisma.family.findFirstOrThrow();
  const assign = { action: "assign", familyId: family.id, version: 0, planId: plan.id, revision: 1 };
  assert.equal((await post(assign)).status, 204);
  const edit = { ...fields, action: "edit", id: plan.id, revision: 1, active: false };
  assert.equal((await post(edit)).status, 204);
  assert.equal((await post(edit)).status, 409);
  assert.equal((await post({ ...assign, version: 1, planId: "free" })).status, 204);
  assert.equal((await post({ ...assign, version: 2, revision: 2 })).status, 409);
  assert.equal((await request("/plans", adminCookie)).status, 200);
});

test("admin billing requires authentication and snapshots prices across edits", async () => {
  const cookie = await signIn();
  const plan = await prisma.plan.create({ data: { name: "Annual test", price: 345, storageMB: 10, members: 2 } });
  const family = await prisma.family.create({ data: { name: "Billing test", planId: plan.id } });
  const body = { familyId: family.id, action: "renew", revision: 1, version: 0 };
  assert.equal((await request("/api/billing", "", "POST", body)).status, 401);
  assert.equal((await request("/api/billing", cookie, "POST", body)).status, 204);
  assert.equal((await request("/api/billing", cookie, "POST", body)).status, 409);
  await prisma.plan.update({ where: { id: plan.id }, data: { price: 500, revision: 2 } });
  const payment = await prisma.payment.findFirstOrThrow({ where: { familyId: family.id } });
  assert.equal(payment.amount, 345);
  assert.equal(payment.source, "Admin");
  assert.equal((await request("/billing", cookie)).status, 200);
  const page = "/billing?familyId=" + family.id;
  assert.match(await (await request(page, cookie)).text().then(html => html.replaceAll("<!-- -->", "")), /Turn on auto-renewal/);
  assert.match(await (await request(page + "&invoice=" + payment.id, cookie)).text(), /₹345/);
});

test("an admin verifies email and resets their password without family signup", async () => {
  assert.equal((await request("/api/session/reset", "", "POST", { email: unverified }, "http://127.0.0.1:3000")).status, 403);
  const response = await login(unverified);
  assert.equal(response.status, 401);
  assert.match((await response.json()).error, /Verify your email/);
  assert.equal(response.headers.get("set-cookie"), null);

  const reset = (address: string) => request("/api/session/reset", "", "POST", { email: address });
  const [allowed, denied, unknown] = await Promise.all([reset(unverified), reset(owner), reset("missing@example.test")]);
  const results = await Promise.all([allowed, denied, unknown].map(async r => [r.status, await r.json()]));
  assert.equal(results[0][0], 200);
  assert.deepEqual(results[1], results[0]);
  assert.deepEqual(results[2], results[0]);
  const codes = await fetch("http://127.0.0.1:9099/emulator/v1/projects/demo-family-health-vault/oobCodes");
  assert.equal(codes.status, 200);
  const { oobCodes } = await codes.json() as {
    oobCodes: { email: string; requestType: string; oobCode: string }[];
  };
  const verification = oobCodes.findLast(code => code.email === unverified && code.requestType === "VERIFY_EMAIL");
  const recovery = oobCodes.findLast(code => code.email === unverified && code.requestType === "PASSWORD_RESET");
  assert.ok(verification);
  assert.ok(recovery);
  assert.ok(!oobCodes.some(code => code.email === owner));

  const firebaseAction = (operation: string, body: unknown) =>
    fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:" + operation + "?key=demo-api-key", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const newPassword = "only-for-the-emulator-reset";
  assert.equal((await firebaseAction("resetPassword", { oobCode: recovery.oobCode, newPassword })).status, 200);
  assert.equal((await login(unverified)).status, 401);
  assert.equal((await firebaseAction("update", { oobCode: verification.oobCode })).status, 200);
  assert.equal((await login(unverified, newPassword)).status, 204);
  assert.equal(await prisma.user.count({ where: { firebaseUid: "test-unverified-admin" } }), 0);
});

test("super admin provisions staff and enforces section permissions and password changes", async () => {
  const superCookie = await signIn();
  const email = "staff-account@example.test";
  const password = "staff-initial-password";
  const manage = (data: object, cookie = superCookie) => request("/api/admins", cookie, "POST", data);
  const create = { action: "create", email, password, permissions: ["families"] };
  assert.equal((await manage(create, "")).status, 401);
  assert.equal((await manage({ ...create, permissions: ["admins"] })).status, 400);
  assert.equal((await manage(create)).status, 204);
  assert.equal((await manage(create)).status, 409);
  const identity = await firebaseAuth().getUserByEmail(email);
  assert.equal(identity.emailVerified, false);
  const signedIn = await login(email, password);
  assert.equal(signedIn.status, 204);
  const staffCookie = signedIn.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await request("/families", staffCookie)).status, 200);
  const overview = await (await request("/", staffCookie)).text();
  assert.doesNotMatch(overview, /Total users/);
  const privatePage = await request("/admins", staffCookie);
  assert.doesNotMatch(await privatePage.text(), /Create staff admin/);
  assert.equal((await manage(create, staffCookie)).status, 403);
  assert.equal((await request("/api/plans", staffCookie, "POST", {})).status, 403);
  assert.equal((await request("/api/billing", staffCookie, "POST", {})).status, 403);
  const family = await prisma.family.findFirstOrThrow();
  const demoUser = await prisma.user.findFirstOrThrow();
  const userChange = { id: demoUser.id, version: demoUser.updatedAt.toISOString(), action: "signout" };
  assert.equal((await request("/api/manage", staffCookie, "PATCH", userChange)).status, 403);

  const uid = identity.uid;
  const reset = await request("/api/session/reset", "", "POST", { email });
  assert.equal(reset.status, 200);
  const codes = await fetch("http://127.0.0.1:9099/emulator/v1/projects/demo-family-health-vault/oobCodes");
  const { oobCodes } = await codes.json() as { oobCodes: { email: string }[] };
  assert.ok(!oobCodes.some(code => code.email === email));

  assert.equal((await manage({ action: "permissions", uid, permissions: ["billing"] })).status, 204);
  assert.doesNotMatch(await (await request("/families", staffCookie)).text(), new RegExp(family.name));
  assert.match(await (await request("/billing", staffCookie)).text(), /Payment history/);
  const replacement = "staff-updated-password";
  assert.equal((await manage({ action: "password", uid, password: replacement })).status, 204);
  await locked(staffCookie);
  assert.equal((await login(email, password)).status, 401);
  const afterPassword = await login(email, replacement);
  assert.equal(afterPassword.status, 204);
  const newCookie = afterPassword.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await manage({ action: "status", uid, active: false })).status, 204);
  await locked(newCookie);
  assert.equal((await login(email, replacement)).status, 401);
  assert.equal((await manage({ action: "status", uid, active: true })).status, 204);
  assert.equal((await login(email, replacement)).status, 204);
});
