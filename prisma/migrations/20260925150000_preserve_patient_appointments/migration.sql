-- Appointment lifetime belongs to the patient. Removing its creator's account
-- must not remove an appointment still belonging to another family member.
ALTER TABLE "Appointment" DROP CONSTRAINT "Appointment_createdById_fkey";
ALTER TABLE "Appointment" ALTER COLUMN "createdById" DROP NOT NULL;
ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
