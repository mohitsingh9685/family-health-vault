CREATE TABLE "Plan" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL UNIQUE,
  "price" INTEGER NOT NULL CHECK ("price" >= 0),
  "members" INTEGER NOT NULL CHECK ("members" > 0),
  "storageMB" INTEGER NOT NULL CHECK ("storageMB" > 0),
  "insights" BOOLEAN NOT NULL DEFAULT false,
  "exportIndex" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "revision" INTEGER NOT NULL DEFAULT 1,
  CHECK ("id" <> 'free' OR ("price" = 0 AND "active"))
);
INSERT INTO "Plan" ("id","name","price","members","storageMB","insights","exportIndex") VALUES
('free','Free',0,3,500,false,false),
('plus','Plus',99,6,5120,true,false),
('premium','Premium',199,12,20480,true,true);
ALTER TABLE "Family" ADD COLUMN "planId" TEXT NOT NULL DEFAULT 'free' REFERENCES "Plan"("id") ON UPDATE CASCADE,
 ADD COLUMN "planVersion" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX "Family_planId_idx" ON "Family"("planId");
CREATE INDEX "MedicalRecord_storage_prefix" ON "MedicalRecord" ("storageKey" text_pattern_ops);
