CREATE TABLE "AdminSession" (
    "tokenHash" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "firebaseUid" TEXT NOT NULL,
    "authTime" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "AdminSession_pkey" PRIMARY KEY ("tokenHash")
);

CREATE INDEX "AdminSession_expiresAt_idx" ON "AdminSession"("expiresAt");
