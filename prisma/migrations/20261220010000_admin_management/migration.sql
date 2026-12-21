ALTER TABLE "User" ADD COLUMN "suspendedAt" TIMESTAMPTZ(3);

CREATE TABLE "AdminEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actorUid" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "relatedId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AdminEvent_targetId_createdAt_idx" ON "AdminEvent"("targetId", "createdAt");
