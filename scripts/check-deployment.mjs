// Production builds must never change the shared database or promote an
// incompatible site while the operator is still preparing the migrations.
import pg from "pg";

if (process.env.VERCEL_ENV === "production") {
  const env = process.env;
  if (!env.DATABASE_URL) throw new Error("Set DATABASE_URL for Production.");
  if (env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error("Remove the Firebase emulator from Production.");
  if (process.argv[2] === "admin") {
    for (const key of ["ADMIN_FIREBASE_UIDS", "FIREBASE_PROJECT_ID", "FIREBASE_WEB_API_KEY",
      "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY"]) {
      if (!env[key]?.trim()) throw new Error("Missing production variable " + key);
    }
    const origin = env.ADMIN_ORIGIN;
    if (!origin || !URL.canParse(origin) || !origin.startsWith("https://") || new URL(origin).origin !== origin) {
      throw new Error("Set ADMIN_ORIGIN to the exact HTTPS origin without a trailing slash.");
    }
  }
  const db = new pg.Client({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 10000 });
  try {
    await db.connect();
    await db.query(`
      SELECT u."suspendedAt", f."planId", f."planVersion", f."renewAt", f."billingDay", f."autoRenew",
             s."tokenHash", e."actorUid", p."storageMB", t."paid", a."permissions"
      FROM "User" u, "Family" f, "AdminSession" s, "AdminEvent" e, "Plan" p, "Payment" t, "StaffAdmin" a
      LIMIT 0
    `);
  } catch (error) {
    const code = /^[A-Z0-9]+$/.test(error.code) ? error.code : "unknown";
    throw new Error("Database readiness check failed (" + code + "). Check connection, permissions and pending Prisma migrations. See docs/admin.md.");
  } finally {
    await db.end();
  }
}
