import { z } from "zod";
import { canonicalValue, measurementUnits } from "@/lib/measurements";

const measurementTypeSchema = z.enum([
  "BLOOD_SUGAR",
  "BLOOD_PRESSURE",
  "WEIGHT",
  "TEMPERATURE",
  "HEART_RATE",
  "OXYGEN_SATURATION",
  "OTHER",
]);

const healthMeasurementSchema = z.object({
  type: measurementTypeSchema,
  // Prisma stores Decimal(65,30); reject overflow before PostgreSQL sees it.
  value: z.number().finite().gt(-1e35).lt(1e35).nullable().optional(),
  unit: z.string().trim().max(30).nullable().optional(),
  systolic: z.number().int().positive().max(2147483647).nullable().optional(),
  diastolic: z.number().int().positive().max(2147483647).nullable().optional(),
  context: z.string().trim().max(100).nullable().optional(),
  measuredAt: z.union([z.iso.datetime({ offset: true }), z.date()])
    .pipe(z.coerce.date()).refine((date) => date.getTime() <= Date.now(), "Measurement date cannot be in the future"),
  notes: z.string().trim().max(2000).nullable().optional(),
});

type HealthMeasurementShape = z.infer<typeof healthMeasurementSchema>;

function validateMeasurementShape(
  data: HealthMeasurementShape,
  ctx: z.RefinementCtx,
) {
  const allowedUnits = measurementUnits[data.type];
  if (allowedUnits && !allowedUnits.includes(data.unit ?? "")) {
    ctx.addIssue({ code: "custom", path: ["unit"], message: `Unit must be ${allowedUnits.join(" or ")}` });
  }
  const canonical = canonicalValue({ ...data, value: data.value, unit: data.unit ?? null });
  if (data.type !== "BLOOD_PRESSURE" && data.type !== "OTHER" && data.value != null &&
      (canonical == null || (data.type === "TEMPERATURE" && canonical <= -273.15))) {
    ctx.addIssue({ code: "custom", path: ["value"], message: "Value is outside the valid range for this measurement and unit" });
  }
  if (data.type === "BLOOD_PRESSURE") {
    if (data.systolic == null || data.diastolic == null) {
      ctx.addIssue({
        code: "custom",
        message: "Blood pressure requires systolic and diastolic values",
        path: ["systolic"],
      });
    } else if (data.systolic <= data.diastolic) {
      ctx.addIssue({
        code: "custom",
        message: "Systolic pressure must be greater than diastolic pressure",
        path: ["systolic"],
      });
    }

    if (data.value != null) {
      ctx.addIssue({
        code: "custom",
        message: "Blood pressure must not use a single value",
        path: ["value"],
      });
    }

    return;
  }

  if (data.value == null) {
    ctx.addIssue({
      code: "custom",
      message: "This measurement requires a value",
      path: ["value"],
    });
  }

  if (data.systolic != null || data.diastolic != null) {
    ctx.addIssue({
      code: "custom",
      message: "Only blood pressure can have systolic or diastolic values",
      path: ["systolic"],
    });
  }
}

export const createHealthMeasurementSchema =
  healthMeasurementSchema.superRefine(validateMeasurementShape);

// PATCH accepts null so changing measurement type can explicitly clear fields.
export const updateHealthMeasurementSchema = healthMeasurementSchema
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be updated",
  });

// PATCH routes validate the complete merged database state before persisting.
export const persistedHealthMeasurementSchema =
  healthMeasurementSchema.superRefine(validateMeasurementShape);

export const createHealthMeasurementAccessSchema = z.object({
  familyId: z.string().uuid(),
});
