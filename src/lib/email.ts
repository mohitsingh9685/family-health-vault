import { createHash } from "node:crypto";
import { z } from "zod";

export class EmailConfigurationError extends Error {
  constructor() {
    super("Account email is not configured correctly.");
    this.name = "EmailConfigurationError";
  }
}

export class EmailDeliveryError extends Error {
  constructor() {
    super("Unable to send the account email. Please try again.");
    this.name = "EmailDeliveryError";
  }
}

export type EmailConfiguration = { apiKey: string; from: string; appOrigin: string };

const emailAddress = z.email().max(254);
const controlCharacters = /[\u0000-\u001f\u007f]/;

export function getEmailConfiguration(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): EmailConfiguration {
  if ([environment.RESEND_API_KEY, environment.RESEND_FROM_EMAIL, environment.APP_URL]
    .some((value) => value !== undefined && controlCharacters.test(value))) {
    throw new EmailConfigurationError();
  }
  const apiKey = environment.RESEND_API_KEY?.trim() ?? "";
  const from = environment.RESEND_FROM_EMAIL?.trim() ?? "";
  const appUrl = environment.APP_URL?.trim() ?? "";
  const placeholderKey = /placeholder|replace[_-]?me|your[_-]|example|change[_-]?me|^re_(?:x+|test|dummy|demo)(?:$|[_-])/i;

  if (!/^re_[A-Za-z0-9_-]{8,}$/.test(apiKey) || placeholderKey.test(apiKey)) {
    throw new EmailConfigurationError();
  }

  const senderAddress = from.match(/^[^<>]+ <([^<>]+)>$/)?.[1] ?? from;
  if (from.length > 320 || controlCharacters.test(from) || !emailAddress.safeParse(senderAddress).success) {
    throw new EmailConfigurationError();
  }

  // Only deployment configuration determines the origin; request headers never do.
  if (!/^https?:\/\/[^/?#\\\s]+\/?$/.test(appUrl)) throw new EmailConfigurationError();
  let origin: URL;
  try {
    origin = new URL(appUrl);
  } catch {
    throw new EmailConfigurationError();
  }
  if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new EmailConfigurationError();
  }
  if (origin.protocol !== "https:" && (
    environment.NODE_ENV === "production" || !["localhost", "127.0.0.1"].includes(origin.hostname)
  )) {
    throw new EmailConfigurationError();
  }

  return { apiKey, from, appOrigin: origin.origin };
}

export function isEmailConfigured(): boolean {
  try {
    getEmailConfiguration();
    return true;
  } catch {
    return false;
  }
}

type AccountEmail = {
  to: string;
  username: string;
  kind: "verify-recovery-email" | "reset-password";
  url: string;
  messageId: string;
};

type EmailDependencies = {
  fetch?: typeof fetch;
  configuration?: EmailConfiguration;
  timeoutMs?: number;
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
}

function messageContent(input: AccountEmail, configuration: EmailConfiguration) {
  const verification = input.kind === "verify-recovery-email";
  if (!verification && input.kind !== "reset-password") throw new EmailDeliveryError();
  const link = new URL(input.url);
  const fragment = new URLSearchParams(link.hash.slice(1));
  const token = fragment.get("token");
  if (link.origin !== configuration.appOrigin || link.username || link.password || link.search ||
      link.pathname !== (verification ? "/verify-recovery-email" : "/reset-password") ||
      fragment.size !== 1 || !token || !/^[A-Za-z0-9_-]{43}$/.test(token) ||
      link.hash !== `#token=${token}`) {
    throw new EmailDeliveryError();
  }
  if (!emailAddress.safeParse(input.to).success || controlCharacters.test(input.to) ||
      !input.username || input.username.length > 100 || controlCharacters.test(input.username) ||
      !input.messageId || input.messageId.length > 256 || controlCharacters.test(input.messageId)) {
    throw new EmailDeliveryError();
  }

  const subject = verification
    ? "Verify your Family Health Vault recovery email"
    : "Reset your Family Health Vault password";
  const action = verification ? "Verify recovery email" : "Reset password";
  const description = verification
    ? "Confirm this email address for account recovery."
    : "Use this link to choose a new password.";
  const expiration = `This link expires in ${verification ? "30" : "15"} minutes and can be used once.`;
  const ignore = "If you did not request this, ignore this email.";

  return {
    from: configuration.from,
    to: [input.to],
    subject,
    text: ["Family Health Vault", subject, `Username: ${input.username}`, description, `${action}: ${link.href}`, expiration, ignore].join("\n\n"),
    html: `<div><h1>Family Health Vault</h1><h2>${subject}</h2><p>Username: <strong>${escapeHtml(input.username)}</strong></p><p>${description}</p><p><a href="${escapeHtml(link.href)}">${action}</a></p><p>${expiration}</p><p>${ignore}</p></div>`,
  };
}

/** Server-only transactional account mail; never log recipients, tokens, or provider bodies. */
export async function sendAccountEmail(
  input: AccountEmail,
  dependencies: EmailDependencies = {},
): Promise<{ id: string }> {
  const configuration = dependencies.configuration ?? getEmailConfiguration();
  let body: string;
  try {
    body = JSON.stringify(messageContent(input, configuration));
  } catch {
    throw new EmailDeliveryError();
  }

  const request = dependencies.fetch ?? fetch;
  const timeoutMs = Number.isFinite(dependencies.timeoutMs)
    ? Math.max(1, Math.min(10_000, dependencies.timeoutMs!))
    : 10_000;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new EmailDeliveryError());
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      (async () => {
        const response = await request("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${configuration.apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": `account-email/${createHash("sha256").update(`${input.kind}:${input.messageId}`).digest("hex")}`,
          },
          body,
          signal: controller.signal,
          cache: "no-store",
          redirect: "error",
        });
        if (!response.ok) throw new EmailDeliveryError();
        const result: unknown = await response.json();
        if (!result || typeof result !== "object" || !("id" in result) ||
            typeof result.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(result.id)) {
          throw new EmailDeliveryError();
        }
        return { id: result.id };
      })(),
      timeout,
    ]);
  } catch {
    // Do not attach a cause: fetch/provider errors can include credentials or token URLs.
    throw new EmailDeliveryError();
  } finally {
    clearTimeout(timer);
  }
}
