ALTER TABLE "User" ADD COLUMN "firebaseUid" TEXT;
ALTER TABLE "User" ADD COLUMN "accountEmail" TEXT;
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;
CREATE UNIQUE INDEX "User_firebaseUid_key" ON "User"("firebaseUid");
CREATE UNIQUE INDEX "User_accountEmail_key" ON "User"("accountEmail");
ALTER TABLE "User" ADD CONSTRAINT "User_password_authority_check" CHECK (
  ("firebaseUid" IS NULL AND "accountEmail" IS NULL AND "passwordHash" IS NOT NULL)
  OR
  ("firebaseUid" IS NOT NULL AND length("firebaseUid") BETWEEN 1 AND 128
   AND "accountEmail" IS NOT NULL AND "accountEmail" = lower("accountEmail")
   AND length("accountEmail") BETWEEN 3 AND 254 AND "passwordHash" IS NULL)
);
CREATE TABLE "FirebaseIdentityDeletion" (
  "firebaseUid" TEXT NOT NULL PRIMARY KEY,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "completedAt" TIMESTAMP(3)
);
CREATE INDEX "FirebaseIdentityDeletion_completedAt_availableAt_idx" ON "FirebaseIdentityDeletion"("completedAt", "availableAt");
