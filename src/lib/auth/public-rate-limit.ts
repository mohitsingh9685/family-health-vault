import { isIP } from "node:net";
import { rateLimitKey, reserveAttempt } from "./rate-limit";

export function trustedClientAddress(request: Request) {
  // Only enable a header that your ingress overwrites. Arbitrary forwarded
  // headers from public clients must never bypass the global request budget.
  const header = process.env.TRUSTED_CLIENT_IP_HEADER;
  if (!header) return null;
  const value = request.headers.get(header)?.split(",")[0]?.trim();
  return value && isIP(value) ? value : null;
}

export async function reservePublicRequest(scope: string, request: Request, globalLimit: number, clientLimit: number) {
  if (!(await reserveAttempt(rateLimitKey(`${scope}:global`, "all"), globalLimit, 60_000))) return false;
  const address = trustedClientAddress(request);
  return !address || reserveAttempt(rateLimitKey(`${scope}:client`, address), clientLimit, 60_000);
}

export function rateLimitResponse() {
  return Response.json({ error: "Too many requests. Please try again shortly." }, {
    status: 429, headers: { "Retry-After": "60", "Cache-Control": "no-store" },
  });
}
