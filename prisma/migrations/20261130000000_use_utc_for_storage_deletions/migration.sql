CREATE OR REPLACE FUNCTION queue_medical_file_deletion() RETURNS TRIGGER AS $$
BEGIN
  IF OLD."storageKey" IS NOT NULL THEN
    INSERT INTO "StorageDeletion" ("storageKey", "availableAt")
      VALUES (
        OLD."storageKey",
        GREATEST(NOW() AT TIME ZONE 'UTC', OLD."createdAt" + INTERVAL '1 hour')
      )
      ON CONFLICT ("storageKey") DO NOTHING;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
