import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

function adapterConflict(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("name" in error) ||
      error.name !== "DriverAdapterError" || !("cause" in error)) return false;
  const cause = error.cause;
  if (!cause || typeof cause !== "object" || !("kind" in cause) || !("originalCode" in cause)) return false;

  // @prisma/adapter-pg 7.9 maps 40001 but leaves 40P01 as a postgres error.
  // Commit errors can reach callers without Prisma's usual P2034 wrapper.
  return (cause.kind === "TransactionWriteConflict" && cause.originalCode === "40001") ||
    (cause.kind === "postgres" && cause.originalCode === "40P01" && "code" in cause && cause.code === "40P01");
}

function retryableConflict(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code === "P2034" ||
      (error.code === "P2010" && adapterConflict(error.meta?.driverAdapterError));
  }
  return adapterConflict(error);
}

// Retry the complete database transaction, including a failure at commit.
export async function retrySerializableTransaction<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (!retryableConflict(error)) throw error;
      if (attempt >= 3) {
        // Existing API error handling turns exhausted conflicts into a safe 409.
        throw new Prisma.PrismaClientKnownRequestError("Transaction conflicted with another operation. Please retry.", {
          code: "P2034",
          clientVersion: Prisma.prismaVersion.client,
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** attempt + Math.floor(Math.random() * 10)));
    }
  }
}

// Only database work belongs in this callback: a serialization retry may run it again.
export async function transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return retrySerializableTransaction(() => prisma.$transaction(work, { isolationLevel: "Serializable" }));
}
