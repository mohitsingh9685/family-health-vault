import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, test } from "node:test";

import { prisma } from "../../src/lib/prisma";
import { hashPassword } from "../../src/lib/password";
import { processStorageDeletions } from "../../src/lib/storage-cleanup";

const base = process.env.FHV_TEST_BASE_URL!;
if (base !== "http://127.0.0.1:3101" || !new URL(process.env.DATABASE_URL!).pathname.startsWith("/fhv_test_")) {
  throw new Error("Isolated local test environment required");
}
after(() => prisma.$disconnect());

const password = "family-security-test-123";
const passwordHash = hashPassword(password);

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

  json(path: string, method: string, body: unknown) {
    return this.request(path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async signIn(username: string) {
    const { csrfToken } = await (await this.request("/api/auth/csrf")).json();
    const response = await this.request("/api/auth/callback/credentials", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" },
      body: new URLSearchParams({ csrfToken, username, password, callbackUrl: base + "/home" }),
    });
    assert.equal(response.status, 200);
    const session = await (await this.request("/api/auth/session")).json();
    assert.ok(session?.user?.id, "Test account must sign in");
  }
}

async function actor(username: string) {
  const user = await prisma.user.create({ data: { username, passwordHash: await passwordHash } });
  const browser = new Browser();
  await browser.signIn(username);
  return { user, browser };
}

async function invitation(browser: Browser, familyId: string) {
  const response = await browser.request(`/api/families/${familyId}/invitations`, { method: "POST" });
  assert.equal(response.status, 201, await response.clone().text());
  return response.json() as Promise<{ code: string; invitation: { id: string } }>;
}

test("invitation use, revocation, and ownership transfer cannot restore a former owner's access", { timeout: 180000 }, async () => {
  const owner = await actor("security_invite_owner");
  const successor = await actor("security_invite_next");
  const outsider = await actor("security_invite_outsider");
  const family = await prisma.family.create({
    data: { name: "Invitation security", members: { create: { userId: owner.user.id, role: "OWNER" } } },
  });

  const first = await invitation(owner.browser, family.id);
  const joined = await successor.browser.json("/api/families/invitations/accept", "POST", { code: first.code });
  assert.equal(joined.status, 201, await joined.clone().text());
  const membership = await joined.json();
  assert.equal((await outsider.browser.json("/api/families/invitations/accept", "POST", { code: first.code })).status, 400);

  const pending = await invitation(owner.browser, family.id);
  const transfer = await owner.browser.json(`/api/families/${family.id}/ownership`, "PATCH", { memberId: membership.id });
  assert.equal(transfer.status, 200, await transfer.clone().text());
  assert.equal(await prisma.familyInvitation.count({ where: { familyId: family.id, acceptedAt: null } }), 0);
  assert.equal((await outsider.browser.json("/api/families/invitations/accept", "POST", { code: pending.code })).status, 400);
  assert.equal((await owner.browser.request(`/api/families/${family.id}/invitations`, { method: "POST" })).status, 403);

  const revocable = await invitation(successor.browser, family.id);
  const revokeBody = { invitationId: revocable.invitation.id };
  assert.equal((await owner.browser.json(`/api/families/${family.id}/invitations`, "DELETE", revokeBody)).status, 403);
  assert.equal((await successor.browser.json(`/api/families/${family.id}/invitations`, "DELETE", revokeBody)).status, 200);
  assert.equal((await outsider.browser.json("/api/families/invitations/accept", "POST", { code: revocable.code })).status, 400);

  const oldMembership = await prisma.familyMember.findUniqueOrThrow({
    where: { userId_familyId: { userId: owner.user.id, familyId: family.id } },
  });
  assert.equal((await successor.browser.request(`/api/families/${family.id}/members/${oldMembership.id}`, { method: "DELETE" })).status, 200);
  assert.equal((await owner.browser.json("/api/families/invitations/accept", "POST", { code: pending.code })).status, 400);
  assert.equal((await owner.browser.request(`/api/families/${family.id}`)).status, 403);

  // Simulate an old invitation already present before this fix. Acceptance
  // must independently check the issuer, even if transfer cleanup did not run.
  const historicalCode = "ABCDEF123456";
  const historical = await prisma.familyInvitation.create({
    data: {
      familyId: family.id,
      invitedByUserId: owner.user.id,
      tokenHash: createHash("sha256").update(historicalCode).digest("hex"),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  assert.equal((await outsider.browser.json("/api/families/invitations/accept", "POST", { code: historicalCode })).status, 400);
  assert.equal((await prisma.familyInvitation.findUniqueOrThrow({ where: { id: historical.id } })).acceptedAt, null);
});

test("an invitation created during ownership transfer cannot survive the transfer", { timeout: 180000 }, async () => {
  const owner = await actor("security_race_owner");
  const successor = await actor("security_race_next");
  for (let attempt = 0; attempt < 4; attempt++) {
    const family = await prisma.family.create({
      data: {
        name: "Invitation transfer race",
        members: { create: [{ userId: owner.user.id, role: "OWNER" }, { userId: successor.user.id }] },
      },
      include: { members: true },
    });
    const target = family.members.find((member) => member.userId === successor.user.id)!;
    const [created, transferred] = await Promise.all([
      owner.browser.request(`/api/families/${family.id}/invitations`, { method: "POST" }),
      owner.browser.json(`/api/families/${family.id}/ownership`, "PATCH", { memberId: target.id }),
    ]);
    assert.equal(transferred.status, 200, await transferred.clone().text());
    assert.ok([201, 403, 409].includes(created.status), await created.clone().text());
    assert.equal(await prisma.familyInvitation.count({ where: { familyId: family.id, acceptedAt: null } }), 0);
  }
});

test("appointments follow patient membership and allow only a current creator or patient to change them", { timeout: 180000 }, async () => {
  const owner = await actor("security_appt_owner");
  const creator = await actor("security_appt_creator");
  const patient = await actor("security_appt_patient");
  const observer = await actor("security_appt_observer");
  const outsider = await actor("security_appt_outsider");
  const family = await prisma.family.create({
    data: {
      name: "Appointment security",
      members: {
        create: [
          { userId: owner.user.id, role: "OWNER" },
          { userId: creator.user.id },
          { userId: patient.user.id },
          { userId: observer.user.id },
        ],
      },
    },
  });
  const input = {
    familyId: family.id,
    patientId: patient.user.id,
    hospitalName: "Test clinic",
    appointmentDateTime: new Date(Date.now() + 86400000).toISOString(),
    timeZone: "Asia/Kolkata",
  };
  const createAppointment = async (browser: Browser) => {
    const response = await browser.json("/api/appointments", "POST", input);
    assert.equal(response.status, 201, await response.clone().text());
    return (await response.json()).appointment as { id: string };
  };
  const appointment = await createAppointment(creator.browser);
  const path = `/api/appointments/${appointment.id}`;
  assert.equal((await new Browser().request(path, { method: "PATCH" })).status, 401);
  assert.equal((await observer.browser.request(path, { method: "PATCH" })).status, 404);
  assert.equal((await outsider.browser.request(path, { method: "DELETE" })).status, 404);
  assert.equal((await observer.browser.request(path, { method: "DELETE" })).status, 404);
  assert.equal((await creator.browser.request(path, { method: "PATCH" })).status, 200);
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).status, "VISITED");
  assert.equal((await outsider.browser.request(`/api/appointments?familyId=${family.id}`)).status, 403);
  assert.equal((await outsider.browser.json("/api/appointments", "POST", input)).status, 403);
  assert.equal((await owner.browser.json("/api/appointments", "POST", { ...input, patientId: outsider.user.id })).status, 403);

  const deletable = await createAppointment(creator.browser);
  assert.equal((await creator.browser.request(`/api/appointments/${deletable.id}`, { method: "DELETE" })).status, 200);
  assert.equal(await prisma.appointment.findUnique({ where: { id: deletable.id } }), null);
  const retained = await createAppointment(creator.browser);

  const record = await prisma.medicalRecord.create({
    data: {
      userId: patient.user.id, title: "Test blood report", type: "BLOOD_REPORT", uploadStatus: "UPLOADED",
      accesses: { create: { familyId: family.id } },
    },
  });
  const measurement = await prisma.healthMeasurement.create({
    data: {
      userId: patient.user.id, type: "WEIGHT", value: 70, unit: "kg", measuredAt: new Date("2026-01-01"),
      accesses: { create: { familyId: family.id } },
    },
  });
  const recordList = `/api/families/${family.id}/medical-records`;
  const measurementList = `/api/families/${family.id}/health-measurements`;
  assert.ok((await (await creator.browser.request(recordList)).json()).medicalRecords.some((item: { id: string }) => item.id === record.id));
  assert.ok((await (await creator.browser.request(measurementList)).json()).measurements.some((item: { id: string }) => item.id === measurement.id));

  assert.equal((await creator.browser.request(`/api/families/${family.id}/membership`, { method: "DELETE" })).status, 200);
  assert.ok(await prisma.appointment.findUnique({ where: { id: retained.id } }), "Creator departure must preserve the patient's appointment");
  assert.equal((await creator.browser.request(`/api/appointments/${retained.id}`, { method: "PATCH" })).status, 404);
  assert.equal((await creator.browser.request(`/api/appointments/${retained.id}`, { method: "DELETE" })).status, 404);
  assert.equal((await creator.browser.request(`/api/appointments?familyId=${family.id}`)).status, 403);
  assert.equal((await creator.browser.request(recordList)).status, 403);
  assert.equal((await creator.browser.request(measurementList)).status, 403);
  assert.equal((await creator.browser.request("/api/account", { method: "DELETE" })).status, 200);
  assert.equal(await prisma.user.findUnique({ where: { id: creator.user.id } }), null);
  const withoutCreator = await prisma.appointment.findUniqueOrThrow({ where: { id: retained.id } });
  assert.equal(withoutCreator.createdById, null, "Deleting the creator must preserve the remaining patient's appointment");
  assert.equal(withoutCreator.patientId, patient.user.id);
  assert.equal((await patient.browser.request(`/api/appointments/${retained.id}`, { method: "PATCH" })).status, 200);

  await createAppointment(owner.browser);
  const patientMembership = await prisma.familyMember.findUniqueOrThrow({
    where: { userId_familyId: { userId: patient.user.id, familyId: family.id } },
  });
  assert.equal((await owner.browser.request(`/api/families/${family.id}/members/${patientMembership.id}`, { method: "DELETE" })).status, 200);
  assert.equal(await prisma.appointment.count({ where: { familyId: family.id, patientId: patient.user.id } }), 0);
  assert.equal((await owner.browser.json("/api/appointments", "POST", input)).status, 403);
  assert.equal((await (await observer.browser.request(recordList)).json()).medicalRecords.length, 0);
  assert.equal((await (await observer.browser.request(measurementList)).json()).measurements.length, 0);
  assert.ok(await prisma.medicalRecord.findUnique({ where: { id: record.id } }));
  assert.ok(await prisma.healthMeasurement.findUnique({ where: { id: measurement.id } }));

  // Patient-account deletion must still remove the patient's own appointments.
  await prisma.familyMember.create({ data: { familyId: family.id, userId: patient.user.id } });
  const patientOwned = await createAppointment(owner.browser);
  assert.equal((await patient.browser.request("/api/account", { method: "DELETE" })).status, 200);
  assert.equal(await prisma.appointment.findUnique({ where: { id: patientOwned.id } }), null);
  assert.equal(await prisma.user.findUnique({ where: { id: patient.user.id } }), null);
});

test("metadata-only creation is refused and cleanup preserves existing metadata while removing abandoned uploads", { timeout: 120000 }, async () => {
  const owner = await actor("security_upload_owner");
  const before = await prisma.medicalRecord.count({ where: { userId: owner.user.id } });
  const response = await owner.browser.json("/api/medical-records", "POST", { title: "Metadata only", type: "BLOOD_REPORT" });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /upload/i);
  assert.equal(await prisma.medicalRecord.count({ where: { userId: owner.user.id } }), before);

  const metadata = await prisma.medicalRecord.create({
    data: { userId: owner.user.id, title: "Legacy metadata", type: "BLOOD_REPORT", createdAt: new Date("2025-01-01") },
  });
  const abandoned = await prisma.medicalRecord.create({
    data: {
      userId: owner.user.id, title: "Abandoned upload", type: "BLOOD_REPORT",
      storageKey: "medical/security-abandoned-upload", createdAt: new Date("2025-01-01"),
    },
  });
  const removed: string[] = [];
  await processStorageDeletions(async (key) => { removed.push(key); });
  assert.ok(await prisma.medicalRecord.findUnique({ where: { id: metadata.id } }));
  assert.equal(await prisma.medicalRecord.findUnique({ where: { id: abandoned.id } }), null);
  assert.ok(removed.includes("medical/security-abandoned-upload"));
  assert.equal(await prisma.storageDeletion.count({ where: { storageKey: "medical/security-abandoned-upload" } }), 0);
});

test("only owners switch plans, quotas include pending uploads and members, exports stay personal", async () => {
  const owner = await actor("plans_owner");
  const member = await actor("plans_member");
  const next = await actor("plans_next");
  const family = await prisma.family.create({ data: { name: "Plan test", members: { create: [
    { userId: owner.user.id, role: "OWNER" }, { userId: member.user.id },
  ] } } });
  const familyId = family.id;
  const choose = (client: Browser, planId: string, version: number) => client.request("/api/subscription", {
    method: "POST", headers: { origin: base, "Content-Type": "application/json" },
    body: JSON.stringify({ familyId, planId, version, revision: 1 }),
  });
  const page = "/subscription?familyId=" + familyId;
  const csv = "/api/subscription/export?familyId=" + familyId;
  assert.equal((await owner.browser.request(page)).status, 200);
  assert.equal((await owner.browser.request(csv)).status, 403);
  assert.equal((await choose(member.browser, "premium", 0)).status, 403);
  const code = await invitation(owner.browser, familyId);
  const tiny = await prisma.plan.create({ data: { name: "Tiny", members: 2, storageMB: 1, price: 1 } });
  assert.equal((await choose(owner.browser, tiny.id, 0)).status, 204);
  const accept = () => next.browser.json("/api/families/invitations/accept", "POST", { code: code.code });
  assert.equal((await accept()).status, 409);
  assert.equal((await owner.browser.request("/api/families/" + familyId + "/invitations", { method: "POST" })).status, 409);
  const record = await prisma.medicalRecord.create({ data: {
    userId: member.user.id, storageKey: "medical/" + familyId + "/reserved", title: "Other member",
    type: "OTHER", fileSize: 1048576,
  } });
  assert.equal((await owner.browser.json("/api/medical-records/upload", "POST", {
    familyId, title: "Test", type: "BLOOD_REPORT", fileName: "a.pdf", fileSize: 1, contentType: "application/pdf",
  })).status, 409);
  assert.equal((await choose(owner.browser, "premium", 0)).status, 409);
  assert.equal((await choose(owner.browser, "premium", 1)).status, 204);
  assert.equal((await accept()).status, 201);
  assert.equal((await choose(owner.browser, tiny.id, 2)).status, 409);
  await prisma.medicalRecord.update({ where: { id: record.id }, data: { uploadStatus: "UPLOADED" } });
  assert.match(await (await owner.browser.request(page)).text(), /Download my report index/);
  assert.doesNotMatch(await (await owner.browser.request(csv)).text(), /Other member/);
  assert.match(await (await member.browser.request(csv)).text(), /Other member/);
  assert.equal((await choose(owner.browser, "free", 2)).status, 204);
  assert.equal((await member.browser.request(csv)).status, 403);
});

test("billing scopes invoices, records failures, extends once and handles scheduled expiry", async () => {
  const { processDue, term } = await import("../../src/lib/billing");
  const feb = term(new Date("2026-01-31T06:00Z"));
  assert.equal(feb.renewAt.toISOString(), "2026-02-28T06:00:00.000Z");
  assert.equal(term(feb.renewAt, feb.billingDay).renewAt.toISOString(), "2026-03-31T06:00:00.000Z");
  const owner = await actor("bill_owner");
  const member = await actor("bill_member");
  const family = await prisma.family.create({ data: { name: "Billing test", members: { create: [
    { userId: owner.user.id, role: "OWNER" }, { userId: member.user.id },
  ] } } });
  const familyId = family.id;
  const post = (client: Browser, body: object, path = "/api/billing") => client.request(path, {
    method: "POST", headers: { origin: base, "Content-Type": "application/json" },
    body: JSON.stringify({ familyId, revision: 1, ...body }),
  });
  const page = "/billing?familyId=" + familyId;
  const current = () => prisma.family.findUniqueOrThrow({ where: { id: familyId } });
  const checkout = { planId: "premium", version: 0 };
  assert.equal((await post(owner.browser, { ...checkout, failed: true }, "/api/subscription")).status, 204);
  assert.equal((await current()).planId, "free");
  assert.equal((await post(owner.browser, checkout, "/api/subscription")).status, 204);
  const initial = await current();
  assert.ok(initial.renewAt);
  const attempt = { version: 1, action: "renew" };
  assert.equal((await post(member.browser, attempt)).status, 403);
  assert.equal((await post(owner.browser, { ...attempt, action: "fail" })).status, 204);
  assert.equal(await prisma.payment.count({ where: { familyId, paid: false } }), 2);
  const results = await Promise.all([post(owner.browser, attempt), post(owner.browser, attempt)]);
  assert.deepEqual(results.map(r => r.status).sort(), [204, 409]);
  const renewal = await prisma.payment.findFirstOrThrow({ where: { familyId, paid: true, kind: "Renewal" } });
  assert.deepEqual(renewal.periodStart, initial.renewAt);
  const invoice = page + "&invoice=" + renewal.id;
  assert.match(await (await owner.browser.request(invoice)).text(), /Demo invoice only/);
  const denied = await member.browser.request(invoice);
  const html = await denied.text();
  assert.match(denied.headers.get("location") || html, /\/family/);
  assert.doesNotMatch(html, /Demo invoice only|Billing test|Total \(INR\)/);
  const other = await prisma.family.create({ data: { name: "Other", members: { create: { userId: owner.user.id, role: "OWNER" } } } });
  assert.doesNotMatch(await (await owner.browser.request("/billing?familyId=" + other.id + "&invoice=" + renewal.id)).text(), /Demo invoice only/);
  assert.equal((await post(owner.browser, { version: 2, action: "enable" })).status, 204);
  const expire = () => prisma.family.update({ where: { id: familyId }, data: { renewAt: new Date(0) } });
  await expire();
  await Promise.all([processDue(), processDue()]);
  assert.equal(await prisma.payment.count({ where: { familyId, source: "Automatic" } }), 1);
  assert.equal((await post(owner.browser, { version: 4, action: "disable" })).status, 204);
  await expire();
  await processDue();
  assert.equal((await current()).planId, "free");
  assert.match(await (await owner.browser.request(page)).text(), /Payment history/);
});
