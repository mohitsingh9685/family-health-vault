import assert from "node:assert/strict";
import { test } from "node:test";
import { signupSchema, loginSchema } from "../src/lib/validation/auth";
import { changePasswordSchema } from "../src/lib/validation/account";
import { createHealthMeasurementSchema } from "../src/lib/validation/health-measurement";
import { normalizeProfilePhone, profileSchema } from "../src/lib/validation/profile";
import { canonicalValue, formatMeasurement } from "../src/lib/measurements";
import { hashPassword, verifyPassword } from "../src/lib/password";
import { readJson, RequestError } from "../src/lib/http";

test("bcrypt cannot silently accept two passwords sharing the first 72 bytes", async () => {
  const password = "é".repeat(36);
  const hash = await hashPassword(password);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword(password + "x", hash), false);
  assert.throws(() => hashPassword(password + "x"));
  assert.equal(signupSchema.safeParse({ username: "alice", password: password + "x" }).success, false);
  assert.equal(loginSchema.safeParse({ username: "alice", password: password + "x" }).success, false);
  assert.equal(changePasswordSchema.safeParse({ currentPassword: "password123", newPassword: password + "x" }).success, false);
});

test("invalid measurement dates, physical values and incompatible units are rejected", () => {
  const base = { type: "WEIGHT", value: 70, unit: "kg", measuredAt: "2026-01-01T12:00:00Z" };
  for (const changes of [{ value: -70 }, { unit: "mg/dL" }, { unit: null }, { measuredAt: null }, { measuredAt: "" }, { measuredAt: "2099-01-01T00:00:00Z" }, { type: "OXYGEN_SATURATION", value: 140, unit: "%" }, { type: "BLOOD_PRESSURE", systolic: 80, diastolic: 120, value: null, unit: "mmHg" }]) {
    assert.equal(createHealthMeasurementSchema.safeParse({ ...base, ...changes }).success, false, JSON.stringify(changes));
  }
  assert.equal(createHealthMeasurementSchema.safeParse(base).success, true);
  assert.equal(createHealthMeasurementSchema.safeParse({ ...base, value: 1e100 }).success, false);
  assert.equal(createHealthMeasurementSchema.safeParse({ ...base, value: 154, unit: "lb" }).success, true);
  assert.equal(createHealthMeasurementSchema.safeParse({ ...base, type: "TEMPERATURE", value: 98.6, unit: "°F" }).success, true);
});

test("date of birth rejects impossible calendar dates and future dates", () => {
  for (const dateOfBirth of ["not-a-date", "2025-02-29", "2099-01-01"]) assert.equal(profileSchema.safeParse({ name: "Test User", dateOfBirth }).success, false);
  assert.equal(profileSchema.safeParse({ name: "Test User", dateOfBirth: "2000-02-29" }).success, true);
});

test("charts convert recorded units and never guess missing units", () => {
  assert.equal(canonicalValue({ type: "WEIGHT", value: 100, unit: "lb" }), 45.359237);
  assert.ok(Math.abs(canonicalValue({ type: "BLOOD_SUGAR", value: 5, unit: "mmol/L" })! - 90.091) < 0.000001);
  assert.ok(Math.abs(canonicalValue({ type: "TEMPERATURE", value: 98.6, unit: "°F" })! - 37) < 0.001);
  assert.equal(canonicalValue({ type: "WEIGHT", value: 100, unit: null }), null);
  assert.match(formatMeasurement({ type: "WEIGHT", value: 100, unit: null, systolic: null, diastolic: null }), /unit not recorded/);
  assert.match(formatMeasurement({ type: "WEIGHT", value: 100, unit: "lb", systolic: null, diastolic: null }), /lb$/);
});

test("JSON parser bounds streamed bodies and rejects non-object input", async () => {
  const request = (body: string, type = "application/json") => new Request("http://localhost/api/test", { method: "POST", headers: { "Content-Type": type }, body });
  for (const body of ["{", "null", "[]", "42"]) await assert.rejects(readJson(request(body)), (e: unknown) => e instanceof RequestError && e.status === 400);
  await assert.rejects(readJson(request("{}", "text/plain")), (e: unknown) => e instanceof RequestError && e.status === 415);
  await assert.rejects(readJson(request(JSON.stringify({ data: "x".repeat(17000) }))), (e: unknown) => e instanceof RequestError && e.status === 413);
  assert.deepEqual(await readJson(request('{"title":"report"}')), { title: "report" });
});

test("profile phone validation follows the selected country's numbering plan", () => {
  assert.equal(normalizeProfilePhone("98765 43210", "IN"), "+919876543210");
  assert.equal(normalizeProfilePhone("98765 4321", "IN"), null);
  assert.equal(normalizeProfilePhone("020 7946 0018", "GB"), "+442079460018");
  assert.equal(normalizeProfilePhone("+442079460018", "IN"), null);
  assert.equal(profileSchema.safeParse({ name: "Test User", phone: "+91987654321" }).success, false);
  assert.equal(profileSchema.parse({ name: "Test User", phone: "+44 20 7946 0018" }).phone, "+442079460018");
});
