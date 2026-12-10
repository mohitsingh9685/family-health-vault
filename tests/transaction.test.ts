import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Prisma } from "../src/generated/prisma/client";
import { prisma } from "../src/lib/prisma";
import { retrySerializableTransaction } from "../src/lib/transaction";

after(() => prisma.$disconnect());

function adapterError(cause: Record<string, unknown>) {
  return Object.assign(new Error("Adapter failure"), { name: "DriverAdapterError", cause });
}
function knownError(code: string, driverAdapterError?: Error) {
  return new Prisma.PrismaClientKnownRequestError("Database operation failed", {
    code, clientVersion: Prisma.prismaVersion.client, meta: driverAdapterError ? { driverAdapterError } : undefined,
  });
}

test("transactions retry the installed adapter's commit serialization and wrapped deadlock errors", async () => {
  const errors = [
    adapterError({ kind: "TransactionWriteConflict", originalCode: "40001" }),
    knownError("P2010", adapterError({ kind: "postgres", originalCode: "40P01", code: "40P01" })),
    knownError("P2034"),
  ];
  for (const error of errors) {
    let calls = 0;
    const result = await retrySerializableTransaction(async () => {
      if (++calls === 1) throw error;
      return "committed";
    });
    assert.equal(result, "committed");
    assert.equal(calls, 2);
  }
});

test("transactions do not retry unrelated adapter failures, constraints, or arbitrary error messages", async () => {
  const errors = [
    new Error("serialization conflict"),
    adapterError({ kind: "DatabaseNotReachable" }),
    adapterError({ kind: "postgres", originalCode: "42501", code: "42501" }),
    knownError("P2002"),
    knownError("P2010", adapterError({ kind: "postgres", originalCode: "23505", code: "23505" })),
  ];
  for (const error of errors) {
    let calls = 0;
    await assert.rejects(
      retrySerializableTransaction(async () => { calls++; throw error; }),
      (actual) => actual === error,
    );
    assert.equal(calls, 1);
  }
});

test("persistent transaction conflicts stop after four attempts and return a safe known conflict", async () => {
  let calls = 0;
  await assert.rejects(
    retrySerializableTransaction(async () => {
      calls++;
      throw adapterError({ kind: "TransactionWriteConflict", originalCode: "40001" });
    }),
    (error) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034",
  );
  assert.equal(calls, 4);
});
