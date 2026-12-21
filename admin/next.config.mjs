import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";

const root = fileURLToPath(new URL("../", import.meta.url));

// Reuse local database and Firebase settings without copying the vault's other secrets.
// Explicit environment variables and admin/.env.local take precedence.
const shared = new URL("../.env", import.meta.url);
if (process.env.NODE_ENV === "development" && existsSync(shared)) {
  const local = parse(readFileSync(shared));
  for (const key of ["DATABASE_URL", "FIREBASE_PROJECT_ID", "FIREBASE_WEB_API_KEY",
    "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY"]) {
    if (local[key]) process.env[key] ??= local[key];
  }
}

/** @type {import("next").NextConfig} */
const config = {
  devIndicators: false,
  turbopack: { root },
  outputFileTracingRoot: root,
  transpilePackages: ["firebase-admin", "jwks-rsa", "jose"],
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Cache-Control", value: "private, no-store, max-age=0" },
        { key: "Content-Security-Policy", value: "base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
      ],
    }];
  },
};

export default config;
