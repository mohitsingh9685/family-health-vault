import assert from "node:assert/strict";
import { test } from "node:test";
import { usernameSchema } from "../src/lib/validation/username";
import { signupSchema } from "../src/lib/validation/auth";

test("usernames normalize case and surrounding spaces consistently", () => {
  assert.equal(usernameSchema.parse("  Mohit.Singh_01  "), "mohit.singh_01");
  for (const username of ["abc", "a_1", "test.user", "z".repeat(30)]) assert.equal(usernameSchema.safeParse(username).success, true);
});

test("usernames reject invalid, ambiguous and oversized forms", () => {
  for (const username of ["", "ab", "z".repeat(31), ".mohit", "mohit_", "a..b", "a b", "a@b.com", "mohit-name", "ｍohit", "मोहित", "<script>"]) {
    assert.equal(usernameSchema.safeParse(username).success, false, username);
  }
  assert.equal(signupSchema.safeParse({ email: "person@example.com", password: "valid-password-123" }).success, false);
});
