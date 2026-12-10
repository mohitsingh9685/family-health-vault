-- Fail rather than silently change ownership if existing data has two owners.
CREATE UNIQUE INDEX "FamilyMember_one_owner" ON "FamilyMember" ("familyId") WHERE "role" = 'OWNER';

ALTER TABLE "MedicalRecordAccess" ADD COLUMN "ownerId" TEXT;
ALTER TABLE "HealthMeasurementAccess" ADD COLUMN "ownerId" TEXT;
UPDATE "MedicalRecordAccess" a SET "ownerId" = r."userId" FROM "MedicalRecord" r WHERE r."id" = a."medicalRecordId";
UPDATE "HealthMeasurementAccess" a SET "ownerId" = m."userId" FROM "HealthMeasurement" m WHERE m."id" = a."measurementId";

-- Remove stale grants left by earlier membership/share races.
DELETE FROM "MedicalRecordAccess" a WHERE NOT EXISTS (SELECT 1 FROM "FamilyMember" m WHERE m."userId" = a."ownerId" AND m."familyId" = a."familyId");
DELETE FROM "HealthMeasurementAccess" a WHERE NOT EXISTS (SELECT 1 FROM "FamilyMember" m WHERE m."userId" = a."ownerId" AND m."familyId" = a."familyId");
ALTER TABLE "MedicalRecordAccess" ALTER COLUMN "ownerId" SET NOT NULL;
ALTER TABLE "HealthMeasurementAccess" ALTER COLUMN "ownerId" SET NOT NULL;
CREATE UNIQUE INDEX "MedicalRecord_id_userId_key" ON "MedicalRecord" ("id", "userId");
CREATE UNIQUE INDEX "HealthMeasurement_id_userId_key" ON "HealthMeasurement" ("id", "userId");
ALTER TABLE "MedicalRecordAccess" DROP CONSTRAINT "MedicalRecordAccess_medicalRecordId_fkey";
ALTER TABLE "HealthMeasurementAccess" DROP CONSTRAINT "HealthMeasurementAccess_measurementId_fkey";
ALTER TABLE "MedicalRecordAccess" ADD CONSTRAINT "MedicalRecordAccess_medicalRecordId_ownerId_fkey" FOREIGN KEY ("medicalRecordId", "ownerId") REFERENCES "MedicalRecord"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HealthMeasurementAccess" ADD CONSTRAINT "HealthMeasurementAccess_measurementId_ownerId_fkey" FOREIGN KEY ("measurementId", "ownerId") REFERENCES "HealthMeasurement"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MedicalRecordAccess" ADD CONSTRAINT "MedicalRecordAccess_ownerId_familyId_fkey" FOREIGN KEY ("ownerId", "familyId") REFERENCES "FamilyMember"("userId", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HealthMeasurementAccess" ADD CONSTRAINT "HealthMeasurementAccess_ownerId_familyId_fkey" FOREIGN KEY ("ownerId", "familyId") REFERENCES "FamilyMember"("userId", "familyId") ON DELETE CASCADE ON UPDATE CASCADE;
