ALTER TABLE "Family" ADD COLUMN "renewAt" TIMESTAMPTZ(3),
    ADD COLUMN "autoRenew" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "billingDay" INTEGER;
CREATE INDEX "Family_renewAt_idx" ON "Family"("renewAt");

CREATE TABLE "Payment" (
    "id" TEXT PRIMARY KEY,
    "familyId" TEXT NOT NULL REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "familyName" TEXT NOT NULL,
    "planName" TEXT NOT NULL,
    "amount" INTEGER NOT NULL CHECK ("amount" > 0),
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "paid" BOOLEAN NOT NULL,
    "periodStart" TIMESTAMPTZ(3) NOT NULL,
    "periodEnd" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Payment_familyId_createdAt_idx" ON "Payment"("familyId","createdAt");
CREATE INDEX "Payment_createdAt_idx" ON "Payment"("createdAt");
