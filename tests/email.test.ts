import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EmailConfigurationError,
  EmailDeliveryError,
  getEmailConfiguration,
  isEmailConfigured,
  sendAccountEmail,
} from "../src/lib/email";

const environment = {
  RESEND_API_KEY: "re_UnitAdapterKey0123456789",
  RESEND_FROM_EMAIL: "Family Health Vault <onboarding@resend.dev>",
  APP_URL: "http://localhost:3000",
  NODE_ENV: "test",
};
const configuration = getEmailConfiguration(environment);
const token = "a".repeat(43);
const verification = {
  to: "recipient@example.com",
  username: "test.user",
  kind: "verify-recovery-email" as const,
  url: `${configuration.appOrigin}/verify-recovery-email#token=${token}`,
  messageId: "unique-verification-1",
};

test("email configuration accepts a test sender and only trusted app origins", () => {
  assert.deepEqual(configuration, {
    apiKey: environment.RESEND_API_KEY,
    from: environment.RESEND_FROM_EMAIL,
    appOrigin: "http://localhost:3000",
  });
  assert.equal(getEmailConfiguration({ ...environment, APP_URL: "http://127.0.0.1:3000/" }).appOrigin, "http://127.0.0.1:3000");
  assert.equal(getEmailConfiguration({ ...environment, APP_URL: "https://vault.example/", NODE_ENV: "production" }).appOrigin, "https://vault.example");
  assert.equal(getEmailConfiguration({ ...environment, RESEND_FROM_EMAIL: "support@vault.example" }).from, "support@vault.example");

  for (const APP_URL of ["", "https://vault.example/path", "https://vault.example/path/..", "https://vault.example?", "https://vault.example#", "https://user:password@vault.example", "https://vault.example/?return=x", "http://vault.example", "http://localhost.evil.example", "//vault.example", "javascript:alert(1)", "https://vault.example\\evil", "https://vault.example\n"]) {
    assert.throws(() => getEmailConfiguration({ ...environment, APP_URL }), EmailConfigurationError, APP_URL);
  }
  assert.throws(() => getEmailConfiguration({ ...environment, NODE_ENV: "production" }), EmailConfigurationError);
});

test("email configuration rejects missing placeholders and invalid senders without disclosing values", () => {
  for (const RESEND_API_KEY of [undefined, "", "re_xxxxxxxxx", "re_your_key_here", "replace-me", "re_placeholder_key", "re_test_123456789", "re_secret\r\nInjected: yes"]) {
    assert.throws(() => getEmailConfiguration({ ...environment, RESEND_API_KEY }), EmailConfigurationError);
  }
  for (const RESEND_FROM_EMAIL of [undefined, "", "not-an-address", "Two <one@example.com>, <two@example.com>", "Vault <one@example.com>\r\nBcc: secret@example.com"]) {
    assert.throws(() => getEmailConfiguration({ ...environment, RESEND_FROM_EMAIL }), EmailConfigurationError);
  }
  try {
    getEmailConfiguration({ ...environment, APP_URL: "https://secret:credential@vault.example" });
    assert.fail("Expected invalid configuration");
  } catch (error) {
    assert.ok(error instanceof EmailConfigurationError);
    assert.doesNotMatch(String(error), /secret|credential/);
  }
});

test("configured status stays false until all required environment values are valid", () => {
  const keys = ["RESEND_API_KEY", "RESEND_FROM_EMAIL", "APP_URL", "NODE_ENV"] as const;
  const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    Object.assign(process.env, environment);
    assert.equal(isEmailConfigured(), true);
    process.env.RESEND_API_KEY = "re_xxxxxxxxx";
    assert.equal(isEmailConfigured(), false);
    delete process.env.RESEND_API_KEY;
    assert.equal(isEmailConfigured(), false);
  } finally {
    for (const key of keys) {
      if (original[key] === undefined) delete process.env[key];
      else Object.assign(process.env, { [key]: original[key] });
    }
  }
});

test("verification sends one branded plain/HTML message with stable idempotency and a token fragment", async () => {
  const requests: RequestInit[] = [];
  const fakeFetch: typeof fetch = async (url, init) => {
    assert.equal(url, "https://api.resend.com/emails");
    assert.ok(init);
    requests.push(init);
    return Response.json({ id: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794" });
  };
  assert.deepEqual(await sendAccountEmail(verification, { configuration, fetch: fakeFetch }), { id: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794" });
  await sendAccountEmail(verification, { configuration, fetch: fakeFetch });
  const request = requests[0];
  const headers = new Headers(request.headers);
  assert.equal(request.method, "POST");
  assert.equal(headers.get("authorization"), `Bearer ${configuration.apiKey}`);
  assert.equal(headers.get("content-type"), "application/json");
  assert.equal(request.redirect, "error");
  assert.equal(request.cache, "no-store");
  assert.ok(request.signal instanceof AbortSignal);
  assert.equal(headers.get("idempotency-key"), new Headers(requests[1].headers).get("idempotency-key"));
  assert.ok(headers.get("idempotency-key")!.length <= 256);
  assert.doesNotMatch(headers.get("idempotency-key")!, /recipient|test\.user/);
  const body = JSON.parse(String(request.body));
  assert.equal(body.from, environment.RESEND_FROM_EMAIL);
  assert.deepEqual(body.to, [verification.to]);
  assert.equal(body.subject, "Verify your Family Health Vault recovery email");
  for (const content of [body.text, body.html]) {
    assert.match(content, /Family Health Vault/);
    assert.match(content, /test\.user/);
    assert.match(content, /30 minutes/);
    assert.match(content, /If you did not request this, ignore this email\./);
    assert.ok(content.includes(`#token=${token}`));
    assert.doesNotMatch(content, /diagnos|medical report|blood|measurement|api.key/i);
  }
});

test("reset messages identify the account, expire in 15 minutes and escape HTML", async () => {
  let sentBody: { text: string; html: string; subject: string } | undefined;
  const input = { ...verification, username: "name<&\"'", kind: "reset-password" as const, url: `${configuration.appOrigin}/reset-password#token=${token}` };
  await sendAccountEmail(input, {
    configuration,
    fetch: async (_, init) => {
      sentBody = JSON.parse(String(init?.body));
      return Response.json({ id: "reset-delivery-id" });
    },
  });
  assert.ok(sentBody);
  assert.equal(sentBody.subject, "Reset your Family Health Vault password");
  assert.match(sentBody.text, /15 minutes/);
  assert.ok(sentBody.text.includes(input.username));
  assert.ok(sentBody.html.includes("name&lt;&amp;&quot;&#39;"));
  assert.ok(!sentBody.html.includes(input.username));
});

test("account mail rejects incorrect origins paths fragments and recipients without sending", async () => {
  let calls = 0;
  const fakeFetch: typeof fetch = async () => { calls++; return Response.json({ id: "unexpected" }); };
  for (const url of ["not-a-url", `https://attacker.example/verify-recovery-email#token=${token}`, `${configuration.appOrigin}/reset-password#token=${token}`, `${configuration.appOrigin}/verify-recovery-email?token=${token}`, `${configuration.appOrigin}/verify-recovery-email#token=short`, `${configuration.appOrigin}/verify-recovery-email#token=${token}&extra=yes`, `http://user:password@localhost:3000/verify-recovery-email#token=${token}`]) {
    await assert.rejects(sendAccountEmail({ ...verification, url }, { configuration, fetch: fakeFetch }), EmailDeliveryError);
  }
  await assert.rejects(sendAccountEmail({ ...verification, to: "a@example.com\r\nBcc: b@example.com" }, { configuration, fetch: fakeFetch }), EmailDeliveryError);
  await assert.rejects(sendAccountEmail({ ...verification, messageId: "" }, { configuration, fetch: fakeFetch }), EmailDeliveryError);
  assert.equal(calls, 0);
});

test("provider errors redirects invalid JSON and missing IDs have one sanitized failure", async () => {
  const secret = "provider-secret-token-recipient@example.com";
  const responses = [
    () => new Response(secret, { status: 403 }),
    () => new Response(secret, { status: 429 }),
    () => new Response(secret, { status: 503 }),
    () => new Response(null, { status: 302, headers: { Location: "https://attacker.example" } }),
    () => new Response(secret, { status: 200 }),
    () => Response.json({ error: secret }),
    () => Response.json({ id: "" }),
    () => Response.json(null),
    () => { throw new Error(secret); },
  ];
  for (const response of responses) {
    let calls = 0;
    await assert.rejects(sendAccountEmail(verification, {
      configuration,
      fetch: async () => { calls++; return response(); },
    }), (error: unknown) => {
      assert.ok(error instanceof EmailDeliveryError);
      assert.doesNotMatch(String(error), /provider-secret|recipient/);
      assert.equal(error.cause, undefined);
      return true;
    });
    assert.equal(calls, 1);
  }
});

test("mail timeout aborts the request and bounds stalled fetch and response parsing", async () => {
  let signal: AbortSignal | null | undefined;
  await assert.rejects(sendAccountEmail(verification, {
    configuration,
    timeoutMs: 5,
    fetch: async (_, init) => {
      signal = init?.signal;
      return new Promise<Response>(() => {});
    },
  }), EmailDeliveryError);
  assert.ok(signal?.aborted);

  await assert.rejects(sendAccountEmail(verification, {
    configuration,
    timeoutMs: 5,
    fetch: async () => new Response(new ReadableStream({ start() {} })),
  }), EmailDeliveryError);
});
