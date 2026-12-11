import "dotenv/config";
import { processStorageDeletions } from "../src/lib/storage-cleanup";
import { prisma } from "../src/lib/prisma";

try {
  const result = await processStorageDeletions();
  console.log(result);
  if (result.failed) process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
