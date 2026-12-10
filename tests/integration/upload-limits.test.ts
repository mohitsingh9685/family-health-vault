import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

import { rateLimitKey } from "../../src/lib/auth/rate-limit";
import { hashPassword } from "../../src/lib/password";
import { prisma } from "../../src/lib/prisma";
import { getUploadLimits } from "../../src/lib/upload-limits";

const base = process.env.FHV_TEST_BASE_URL!;
if (base !== "http://127.0.0.1:3101" || !new URL(process.env.DATABASE_URL!).pathname.startsWith("/fhv_test_")) {
  throw new Error("Isolated local test environment required");
}
const testLimits = getUploadLimits();
assert.deepEqual(testLimits, { uploadsPerHour: 5, storageBytes: 1048576, recordCount: 3 }, "Run with the isolated integration runner's upload limits");
after(() => prisma.$disconnect());

const password = "upload-limit-test-123";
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

  prepare(body: unknown) {
    return this.request("/api/medical-records/upload", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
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
    assert.ok((await (await this.request("/api/auth/session")).json())?.user?.id);
  }
}

async function fixture(username: string) {
  const user = await prisma.user.create({ data: { username, passwordHash: await passwordHash } });
  const family = await prisma.family.create({
    data: { name: "Upload limits test", members: { create: { userId: user.id, role: "OWNER" } } },
  });
  const browser = new Browser();
  await browser.signIn(username);
  return {
    user,
    browser,
    body: {
      familyId: family.id, title: "Test report", type: "BLOOD_REPORT",
      fileName: "report.pdf", contentType: "application/pdf", fileSize: 16,
    },
    async dispose() {
      const records = await prisma.medicalRecord.findMany({
        where: { userId: user.id }, select: { storageKey: true },
      });
      await prisma.family.deleteMany({ where: { id: family.id } });
      await prisma.user.deleteMany({ where: { id: user.id } });
      // No test uploads are sent to S3. Remove only this fixture's fresh jobs,
      // so another endpoint's after() callback cannot try external cleanup.
      const keys = records.flatMap((record) => record.storageKey ? [record.storageKey] : []);
      await prisma.storageDeletion.deleteMany({ where: { storageKey: { in: keys } } });
    },
  };
}

async function removeReservation(recordId: string) {
  const record = await prisma.medicalRecord.delete({ where: { id: recordId } });
  if (record.storageKey) {
    await prisma.storageDeletion.deleteMany({ where: { storageKey: record.storageKey } });
  }
}

test("upload configuration has bounded defaults and rejects invalid limits", () => {
  assert.deepEqual(getUploadLimits({}), { uploadsPerHour: 20, storageBytes: 1073741824, recordCount: 1000 });
  for (const name of ["UPLOADS_PER_HOUR", "UPLOAD_STORAGE_LIMIT_MB", "UPLOAD_RECORD_LIMIT"]) {
    for (const value of ["0", "-1", "1.5", "", "NaN", "9007199254740992"]) {
      assert.throws(() => getUploadLimits({ [name]: value }), new RegExp(name));
    }
  }
});

test("parallel pending uploads cannot exceed the account record limit", { timeout: 120000 }, async () => {
  const account = await fixture("uploads_parallel");
  try {
    const responses = await Promise.all(Array.from({ length: 4 }, () => account.browser.prepare(account.body)));
    assert.deepEqual(responses.map((response) => response.status).sort(), [201, 201, 201, 409]);
    const records = await prisma.medicalRecord.findMany({ where: { userId: account.user.id } });
    assert.equal(records.length, 3);
    assert.ok(records.every((record) => record.uploadStatus === "PENDING"));
    for (const response of responses) {
      const result = await response.json();
      if (response.status === 201) {
        assert.ok(records.some((record) => record.id === result.medicalRecordId));
        assert.equal(new URL(result.uploadUrl).searchParams.get("X-Amz-Expires"), "300");
      } else {
        assert.match(result.error, /limit/i);
        assert.equal(result.uploadUrl, undefined);
      }
    }
  } finally { await account.dispose(); }
});

test("approved pending byte counts reserve storage up to the exact account boundary", { timeout: 120000 }, async () => {
  const account = await fixture("uploads_bytes");
  try {
    const first = await account.browser.prepare({ ...account.body, fileSize: 600000 });
    assert.equal(first.status, 201, await first.clone().text());
    const second = await account.browser.prepare({ ...account.body, fileSize: testLimits.storageBytes - 600000 });
    assert.equal(second.status, 201, await second.clone().text());
    const rejected = await account.browser.prepare({ ...account.body, fileSize: 1 });
    assert.equal(rejected.status, 409);
    const result = await rejected.json();
    assert.match(result.error, /storage limit/i);
    assert.equal(result.uploadUrl, undefined);
    const usage = await prisma.medicalRecord.aggregate({
      where: { userId: account.user.id }, _count: { _all: true }, _sum: { fileSize: true },
    });
    assert.equal(usage._count._all, 2);
    assert.equal(usage._sum.fileSize, testLimits.storageBytes);
  } finally { await account.dispose(); }
});

test("invalid or unauthorized upload preparations create no records and consume no account upload budget", { timeout: 120000 }, async () => {
  const account = await fixture("uploads_validation");
  try {
    assert.equal((await new Browser().prepare(account.body)).status, 401);
    assert.equal((await account.browser.prepare({ ...account.body, fileSize: 10 * 1024 * 1024 + 1 })).status, 400);
    assert.equal((await account.browser.prepare({ ...account.body, fileSize: 0 })).status, 400);
    assert.equal((await account.browser.prepare({ ...account.body, contentType: "text/html" })).status, 400);
    assert.equal((await account.browser.prepare({ ...account.body, familyId: randomUUID() })).status, 403);
    assert.equal(await prisma.medicalRecord.count({ where: { userId: account.user.id } }), 0);
    assert.equal(await prisma.loginRateLimit.findUnique({
      where: { key: rateLimitKey("upload-prepare", account.user.id) },
    }), null);
    assert.equal((await account.browser.prepare(account.body)).status, 201);
  } finally { await account.dispose(); }
});

test("the hourly preparation budget remains enforced after reservations are deleted", { timeout: 120000 }, async () => {
  const account = await fixture("uploads_hourly");
  try {
    for (let attempt = 0; attempt < testLimits.uploadsPerHour; attempt++) {
      const response = await account.browser.prepare(account.body);
      assert.equal(response.status, 201, await response.clone().text());
      await removeReservation((await response.json()).medicalRecordId);
    }
    const rejected = await account.browser.prepare(account.body);
    assert.equal(rejected.status, 429);
    assert.equal(rejected.headers.get("Retry-After"), "3600");
    const result = await rejected.json();
    assert.match(result.error, /hour/i);
    assert.equal(result.uploadUrl, undefined);
    assert.equal(await prisma.medicalRecord.count({ where: { userId: account.user.id } }), 0);
  } finally { await account.dispose(); }
});
