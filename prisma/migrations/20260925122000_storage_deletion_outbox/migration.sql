CREATE TABLE "StorageDeletion" (
  "storageKey" TEXT PRIMARY KEY,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseUntil" TIMESTAMP(3),
  "attempts" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "StorageDeletion_availableAt_idx" ON "StorageDeletion" ("availableAt");

-- Covers explicit record deletion AND account cascades in the same transaction.
-- The delay prevents an outstanding presigned upload from recreating a file.
CREATE FUNCTION queue_medical_file_deletion() RETURNS TRIGGER AS $$
BEGIN
  IF OLD."storageKey" IS NOT NULL THEN
    INSERT INTO "StorageDeletion" ("storageKey", "availableAt")
      VALUES (OLD."storageKey", GREATEST(NOW(), OLD."createdAt" + INTERVAL '1 hour'))
      ON CONFLICT ("storageKey") DO NOTHING;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER medical_file_deletion BEFORE DELETE ON "MedicalRecord"
  FOR EACH ROW EXECUTE FUNCTION queue_medical_file_deletion();
