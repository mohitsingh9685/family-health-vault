import assert from "node:assert/strict";
import { after, test } from "node:test";
import { prisma } from "../../src/lib/prisma";
import { rateLimitKey } from "../../src/lib/auth/rate-limit";

const base = process.env.FHV_TEST_BASE_URL!;
if (base !== "http://127.0.0.1:3101" || !new URL(process.env.DATABASE_URL!).pathname.startsWith("/fhv_test_")) throw new Error("Local test environment required");
after(() => prisma.$disconnect());

class Browser {
  cookies = new Map<string, string>();
  async request(path: string, init: RequestInit = {}) {
    const response = await fetch(base + path, { ...init, redirect: "manual", headers: { ...init.headers, cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } });
    for (const cookie of response.headers.getSetCookie()) {
      const part = cookie.split(";")[0];
      const at = part.indexOf("=");
      this.cookies.set(part.slice(0, at), part.slice(at + 1));
    }
    return response;
  }
  json(path: string, method: string, body: unknown) {
    return this.request(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }
  async signIn(username: string, password = "test-password-123") {
    const { csrfToken } = await (await this.request("/api/auth/csrf")).json();
    const response = await this.request("/api/auth/callback/credentials", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" }, body: new URLSearchParams({ csrfToken, username, password, callbackUrl: base + "/home" }) });
    assert.equal(response.status, 200);
    const session = await (await this.request("/api/auth/session")).json();
    assert.ok(session?.user?.id, "Sign in should create an authenticated session");
    return session.user.id as string;
  }
}

async function assertPageRedirect(response: Response, destination: string) {
  if (response.status >= 300 && response.status < 400) {
    assert.equal(response.headers.get("location"), destination);
    return;
  }
  // App Router can start streaming the root loading UI before redirect() runs.
  assert.equal(response.status, 200);
  const html = await response.text();
  const redirectTag = html.match(/<meta\b[^>]*>/g)?.find((tag) => tag.includes('http-equiv="refresh"'));
  const target = redirectTag?.match(/content="\d+;url=([^"]+)"/)?.[1].replaceAll("&amp;", "&");
  assert.equal(target, destination, "Streamed redirect should point to the expected page");
  assert.ok(!html.includes('name="dateOfBirth"'), "Protected profile form must not render before redirecting");
}

test("HTTP validation, family isolation, and password revocation work together", { timeout: 180000 }, async () => {
  const first = new Browser();
  const secondSession = new Browser();
  const stranger = new Browser();
  assert.equal((await first.request("/api/health-measurements")).status, 401);
  assert.equal((await first.request("/api/auth/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: "null" })).status, 400);
  const username = "http_owner";
  assert.equal((await first.json("/api/auth/signup", "POST", { username, password: "test-password-123" })).status, 201);
  assert.equal((await stranger.json("/api/auth/signup", "POST", { username: "http_stranger", password: "test-password-123" })).status, 201);
  const ownerId = await first.signIn(username);
  await secondSession.signIn(username);
  await stranger.signIn("http_stranger");
  const familyResponse = await first.json("/api/families", "POST", { name: "Regression family" });
  assert.equal(familyResponse.status, 201);
  const family = await familyResponse.json();
  assert.ok(family.id);
  assert.equal((await stranger.request(`/api/families/${family.id}`)).status, 403);
  const reading = { familyId: family.id, type: "WEIGHT", value: 70, unit: "kg", measuredAt: "2026-01-01T12:00:00Z" };
  assert.equal((await first.json("/api/health-measurements", "POST", { ...reading, measuredAt: null })).status, 400);
  assert.equal((await first.json("/api/health-measurements", "POST", { ...reading, familyId: undefined })).status, 403);
  const saved = await first.json("/api/health-measurements", "POST", reading);
  assert.equal(saved.status, 201, await saved.clone().text());
  const { measurement } = await saved.json();
  assert.equal((await stranger.request(`/api/health-measurements/${measurement.id}`)).status, 404);
  assert.equal((await stranger.json(`/api/health-measurements/${measurement.id}`, "PATCH", { value: 90 })).status, 404);
  assert.equal((await first.json(`/api/health-measurements/${measurement.id}`, "PATCH", { type: "OXYGEN_SATURATION", value: 140, unit: "%" })).status, 400);
  assert.equal((await first.json(`/api/health-measurements/${measurement.id}`, "PATCH", { value: 71 })).status, 200);
  assert.equal((await first.json("/api/profile", "POST", { name: "Test User", dateOfBirth: "not-a-date" })).status, 400);
  assert.equal((await first.json("/api/profile", "POST", { name: "Test User", dateOfBirth: "2000-01-01" })).status, 200);
  for (const page of ["/home", "/health-records", "/health-trends", "/appointments", "/settings"]) {
    const response = await first.request(`${page}?familyId=${family.id}`);
    assert.equal(response.status, 200, `Render ${page}`);
    assert.ok((await response.text()).includes("Mobile navigation"), `${page} should render app navigation`);
  }
  assert.equal((await first.request("/api/cron/storage-cleanup")).status, 401);
  assert.equal((await first.json("/api/account/password", "PATCH", { currentPassword: "test-password-123", newPassword: "new-password-123" })).status, 200);
  assert.equal((await first.request("/api/health-measurements")).status, 401);
  assert.equal((await secondSession.request("/api/health-measurements")).status, 401);
  await first.signIn(username, "new-password-123");
  assert.equal((await first.request("/api/account", { method: "DELETE" })).status, 409);
  assert.equal((await first.request(`/api/families/${family.id}`, { method: "DELETE" })).status, 200);
  assert.equal((await first.request("/api/account", { method: "DELETE" })).status, 200);
  assert.equal((await first.request("/api/health-measurements")).status, 401);
  assert.equal(await prisma.user.findUnique({ where: { id: ownerId } }), null);
});

test("simultaneous ownership transfers leave exactly one owner", { timeout: 120000 }, async () => {
  const owner = new Browser();
  const username = "http_transfer";
  assert.equal((await owner.json("/api/auth/signup", "POST", { username, password: "test-password-123" })).status, 201);
  const ownerId = await owner.signIn(username);
  const family = await (await owner.json("/api/families", "POST", { name: "Ownership race" })).json();
  const targets = await Promise.all([1, 2].map(async (i) => {
    const user = await prisma.user.create({ data: { username: `transfer_target_${i}`, passwordHash: "test" } });
    return prisma.familyMember.create({ data: { userId: user.id, familyId: family.id } });
  }));
  const responses = await Promise.all(targets.map((member) => owner.json(`/api/families/${family.id}/ownership`, "PATCH", { memberId: member.id })));
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 403]);
  const owners = await prisma.familyMember.findMany({ where: { familyId: family.id, role: "OWNER" } });
  assert.equal(owners.length, 1);
  assert.notEqual(owners[0].userId, ownerId);
  assert.equal((await owner.request(`/api/families/${family.id}/members/${owners[0].id}`, { method: "DELETE" })).status, 403);
});

test("username availability and simultaneous mixed-case signup enforce one account", { timeout: 120000 }, async () => {
  const browser = new Browser();
  let response = await browser.request("/api/auth/username-availability?username=Unique.Person");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { username: "unique.person", available: true });
  const registrations = await Promise.all(["Unique.Person", "unique.person", " UNIQUE.PERSON "].map((username) =>
    browser.json("/api/auth/signup", "POST", { username, password: "test-password-123" }),
  ));
  assert.deepEqual(registrations.map((r) => r.status).sort(), [201, 409, 409]);
  for (const registration of registrations) {
    const body = await registration.json();
    if (registration.status === 409) assert.equal(body.error, "Username already taken");
    else { assert.equal(body.username, "unique.person"); assert.equal("email" in body, false); }
  }
  response = await browser.request("/api/auth/username-availability?username=UNIQUE.PERSON");
  assert.deepEqual(await response.json(), { username: "unique.person", available: false });
  assert.equal((await browser.request("/api/auth/username-availability?username=a..b")).status, 400);
  const userId = await browser.signIn("UNIQUE.PERSON");
  assert.equal(await prisma.user.count({ where: { username: "unique.person" } }), 1);
  const session = await (await browser.request("/api/auth/session")).json();
  assert.equal(session.user.username, "unique.person");
  assert.equal("email" in session.user, false);
  assert.equal((await prisma.user.findUnique({ where: { id: userId } }))?.legacyEmail, null);
  await assert.rejects(prisma.user.create({ data: { username: "Unique.Person", passwordHash: "test" } }));
});

test("onboarding requires sign-in and renamed pages preserve family context", { timeout: 120000 }, async () => {
  const browser = new Browser();
  const anonymous = await browser.request("/onboarding/profile");
  await assertPageRedirect(anonymous, "/signin");
  await browser.signIn("unique.person");
  const onboarding = await browser.request("/onboarding/profile");
  assert.equal(onboarding.status, 200);
  assert.ok((await onboarding.text()).includes("unique.person"));
  const profile = await browser.request("/profile?familyId=test-family");
  await assertPageRedirect(profile, "/settings?section=profile&familyId=test-family");
  await assertPageRedirect(await browser.request("/medical-record?familyId=test-family"), "/health-records?familyId=test-family");
  await assertPageRedirect(await browser.request("/medical-record?familyId=one&familyId=two"), "/health-records");
});

test("sign-in distinguishes throttling from bad credentials and recovers after the limit window", { timeout: 120000 }, async () => {
  const browser = new Browser();
  const username = "http_throttled";
  assert.equal((await browser.json("/api/auth/signup", "POST", { username, password: "test-password-123" })).status, 201);
  const attempt = async (password: string) => {
    const { csrfToken } = await (await browser.request("/api/auth/csrf")).json();
    const response = await browser.request("/api/auth/callback/credentials", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" },
      body: new URLSearchParams({ csrfToken, username, password, callbackUrl: base + "/home" }),
    });
    return new URL((await response.json()).url);
  };
  assert.equal((await attempt("incorrect-password")).searchParams.get("code"), "credentials");
  const key = rateLimitKey("login", username);
  await prisma.loginRateLimit.update({ where: { key }, data: { failedAttempts: 10, windowStartedAt: new Date() } });
  const limited = await attempt("test-password-123");
  assert.equal(limited.searchParams.get("error"), "CredentialsSignin");
  assert.equal(limited.searchParams.get("code"), "rate_limited");
  assert.equal((await (await browser.request("/api/auth/session")).json())?.user, undefined);
  await prisma.loginRateLimit.update({ where: { key }, data: { windowStartedAt: new Date(Date.now() - 16 * 60 * 1000) } });
  await browser.signIn(username);
  assert.equal(await prisma.loginRateLimit.findUnique({ where: { key } }), null);
});

test("record and appointment pages paginate after server-side filtering", { timeout: 120000 }, async () => {
  const browser = new Browser();
  const username = "http_list_pagination";
  assert.equal((await browser.json("/api/auth/signup", "POST", { username, password: "test-password-123" })).status, 201);
  const userId = await browser.signIn(username);
  const family = await (await browser.json("/api/families", "POST", { name: "Pagination family" })).json();
  await prisma.medicalRecord.createMany({
    data: Array.from({ length: 27 }, (_, index) => ({
      userId, title: `Pagination record item ${index}.`, uploadStatus: "UPLOADED",
      type: index === 0 ? "PRESCRIPTION" : "BLOOD_REPORT", createdAt: new Date(Date.UTC(2025, 0, index + 1)),
    })),
  });
  await prisma.appointment.createMany({
    data: Array.from({ length: 27 }, (_, index) => ({
      familyId: family.id, patientId: userId, createdById: userId, hospitalName: `Pagination clinic item ${index}.`,
      hospitalAddress: "Clinic address", doctorName: "Test doctor", timeZone: "UTC",
      appointmentDate: new Date(Date.UTC(2025, 0, index + 1)), status: index === 26 ? "VISITED" : "UPCOMING",
    })),
  });
  async function page(path: string, filters = "") {
    const response = await browser.request(`/${path}?familyId=${family.id}${filters}`);
    assert.equal(response.status, 200);
    return response.text();
  }
  const firstRecords = await page("health-records");
  assert.match(firstRecords, /Pagination record item 26\./);
  assert.doesNotMatch(firstRecords, /Pagination record item 0\./);
  assert.match(await page("health-records", "&page=2"), /Pagination record item 0\./);
  assert.match(await page("health-records", "&type=PRESCRIPTION"), /Pagination record item 0\./);

  const firstAppointments = await page("appointments");
  assert.match(firstAppointments, /Pagination clinic item 0\./);
  assert.doesNotMatch(firstAppointments, /Pagination clinic item 26\./);
  assert.match(await page("appointments", "&page=2"), /Pagination clinic item 26\./);
  assert.match(await page("appointments", "&status=VISITED"), /Pagination clinic item 26\./);
});

test("suspended legacy users cannot sign in or reuse existing sessions", async () => {
  const client = new Browser();
  const username = "legacy_suspended";
  assert.equal((await client.json("/api/auth/signup", "POST", { username, password: "test-password-123" })).status, 201);
  const id = await client.signIn(username);
  await prisma.user.update({ where: { id }, data: { suspendedAt: new Date(), sessionVersion: { increment: 1 } } });
  assert.equal((await client.request("/api/health-measurements")).status, 401);
  await assert.rejects(new Browser().signIn(username), /Sign in should create an authenticated session/);
  await prisma.user.update({ where: { id }, data: { suspendedAt: null } });
  assert.equal(await new Browser().signIn(username), id);
});
