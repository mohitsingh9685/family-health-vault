import assert from "node:assert/strict";
import { test } from "node:test";
import { firebaseConfiguration, FirebaseConfigurationError } from "../src/lib/auth/firebase";
import { identifierSchema, firebaseSignupSchema } from "../src/lib/validation/identity";

test("Firebase emulator credentials are restricted to local demo projects", () => {
  const env = { NODE_ENV: "test", FIREBASE_PROJECT_ID: "demo-family-health-vault", FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099" } as NodeJS.ProcessEnv;
  assert.equal(firebaseConfiguration(env).emulator, "127.0.0.1:9099");
  for (const changes of [{ NODE_ENV: "production" }, { VERCEL: "1" }, { FIREBASE_PROJECT_ID: "real-health-vault" }, { FIREBASE_AUTH_EMULATOR_HOST: "example.com:9099" }]) {
    assert.throws(() => firebaseConfiguration({ ...env, ...changes } as NodeJS.ProcessEnv), FirebaseConfigurationError);
  }
  assert.throws(() => firebaseConfiguration({} as NodeJS.ProcessEnv), FirebaseConfigurationError);
  assert.throws(() => firebaseConfiguration({ FIREBASE_PROJECT_ID: "your-project-id", FIREBASE_WEB_API_KEY: "replace_me" }), FirebaseConfigurationError);
});

test("account identifiers normalize email and username while signup requires both", () => {
  assert.equal(identifierSchema.parse(" Person.Name "), "person.name");
  assert.equal(identifierSchema.parse(" Person@Example.COM "), "person@example.com");
  assert.equal(identifierSchema.safeParse("a@bad").success, false);
  assert.equal(firebaseSignupSchema.safeParse({ username: "person", password: "test-password-123" }).success, false);
  assert.equal(firebaseSignupSchema.safeParse({ username: "person", email: "person@example.test", password: "test-password-123" }).success, true);
});
