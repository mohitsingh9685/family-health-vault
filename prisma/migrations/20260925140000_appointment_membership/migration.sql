-- An appointment is shared only while its patient belongs to this family.
-- Remove stale rows before enforcing the same rule for future writes.
DELETE FROM "Appointment" a
WHERE NOT EXISTS (
  SELECT 1 FROM "FamilyMember" m
  WHERE m."userId" = a."patientId" AND m."familyId" = a."familyId"
);

ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_patientId_familyId_fkey"
  FOREIGN KEY ("patientId", "familyId")
  REFERENCES "FamilyMember" ("userId", "familyId")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "Appointment_patientId_familyId_idx" ON "Appointment" ("patientId", "familyId");
