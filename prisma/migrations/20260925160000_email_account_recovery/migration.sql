-- Old email values were never verified. Do not backfill recovery addresses.
ALTER TABLE "User" ADD COLUMN "recoveryEmail" TEXT;
ALTER TABLE "User" ADD COLUMN "recoveryEmailVerifiedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "User_recoveryEmail_key" ON "User"("recoveryEmail");
ALTER TABLE "User" ADD CONSTRAINT "User_recovery_email_verification_check" CHECK (
  ("recoveryEmail" IS NULL AND "recoveryEmailVerifiedAt" IS NULL)
  OR ("recoveryEmail" IS NOT NULL AND "recoveryEmailVerifiedAt" IS NOT NULL
      AND "recoveryEmail" = lower("recoveryEmail")
      AND length("recoveryEmail") BETWEEN 3 AND 254)
);

CREATE TYPE "AccountRecoveryPurpose" AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET');
CREATE TABLE "AccountRecoveryToken" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "purpose" "AccountRecoveryPurpose" NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "sessionVersion" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccountRecoveryToken_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AccountRecoveryToken_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AccountRecoveryToken_tokenHash_key" ON "AccountRecoveryToken"("tokenHash");
CREATE UNIQUE INDEX "AccountRecoveryToken_userId_purpose_key" ON "AccountRecoveryToken"("userId", "purpose");
CREATE INDEX "AccountRecoveryToken_expiresAt_idx" ON "AccountRecoveryToken"("expiresAt");
