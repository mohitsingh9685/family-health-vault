import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import pg from "pg";
import { usernameSchema } from "../../src/lib/validation/username";

if (!new URL(process.env.DATABASE_URL!).pathname.startsWith("/fhv_test_")) throw new Error("Isolated test database required");

test("username migration preserves accounts and resolves normalized collisions", async () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const schema = `migration_test_${randomBytes(5).toString("hex")}`;
  try {
    await client.query("BEGIN");
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET LOCAL search_path TO "${schema}"`);
    await client.query('CREATE TABLE "User" (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, "passwordHash" TEXT NOT NULL, "sessionVersion" INTEGER NOT NULL DEFAULT 0, "createdAt" TIMESTAMP NOT NULL DEFAULT NOW())');
    const emails = ["mohit@example.com", "Mohit@other.example", "mohit_2@example.com", "a..b@example.com", "a b@example.com", "x@example.com", ".....@example.com", "@example.com", "long_username_with_a_trailing___character@example.com"];
    for (let i = 0; i < emails.length; i++) {
      await client.query('INSERT INTO "User" (id, email, "passwordHash") VALUES ($1, $2, $3)', [String(i), emails[i], `unchanged-hash-${i}`]);
    }
    const migration = readFileSync("prisma/migrations/20260925130000_username_identity/migration.sql", "utf8");
    await client.query(migration);
    const { rows } = await client.query('SELECT * FROM "User" ORDER BY id');
    assert.equal(rows.length, emails.length);
    assert.equal(new Set(rows.map((row) => row.username)).size, emails.length);
    for (const row of rows) {
      assert.equal(usernameSchema.safeParse(row.username).success, true, row.username);
      assert.equal(row.passwordHash, `unchanged-hash-${row.id}`);
      assert.equal(row.email, emails[Number(row.id)]);
      assert.equal(row.sessionVersion, 1);
    }
    assert.equal(rows[0].username, "mohit");
    assert.equal(rows[1].username, "mohit_2");
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});
