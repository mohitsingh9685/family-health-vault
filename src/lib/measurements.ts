export const measurementUnits: Record<string, string[]> = {
  BLOOD_PRESSURE: ["mmHg"], BLOOD_SUGAR: ["mg/dL", "mmol/L"],
  WEIGHT: ["kg", "lb"], TEMPERATURE: ["°C", "°F"],
  HEART_RATE: ["bpm"], OXYGEN_SATURATION: ["%"],
};

type Reading = { type: string; value: unknown; unit: string | null; systolic: number | null; diastolic: number | null };

// Convert only explicitly stated units. Never guess units for older records.
export function canonicalValue(reading: Pick<Reading, "type" | "value" | "unit">): number | null {
  if (reading.value == null) return null;
  const value = Number(reading.value);
  if (!Number.isFinite(value)) return null;
  const unit = reading.unit?.trim().toLowerCase();
  switch (reading.type) {
    case "WEIGHT": return value > 0 ? unit === "kg" ? value : unit === "lb" ? value * 0.45359237 : null : null;
    case "BLOOD_SUGAR": return value > 0 ? unit === "mg/dl" ? value : unit === "mmol/l" ? value * 18.0182 : null : null;
    case "OXYGEN_SATURATION": return unit === "%" && value >= 0 && value <= 100 ? value : null;
    case "HEART_RATE": return unit === "bpm" && value > 0 ? value : null;
    case "TEMPERATURE": return unit === "°c" ? value : unit === "°f" ? (value - 32) * 5 / 9 : null;
    default: return null;
  }
}

export function formatMeasurement(reading: Reading | undefined): string {
  if (!reading) return "--";
  if (reading.type === "BLOOD_PRESSURE") {
    return reading.systolic != null && reading.diastolic != null
      ? `${reading.systolic}/${reading.diastolic} ${reading.unit || "(unit not recorded)"}` : "--";
  }
  if (reading.value == null) return "--";
  return `${Number(reading.value).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${reading.unit || "(unit not recorded)"}`;
}

export function formatVitals(readings: Reading[]) {
  return {
    bloodPressure: formatMeasurement(readings.find((r) => r.type === "BLOOD_PRESSURE")),
    weight: formatMeasurement(readings.find((r) => r.type === "WEIGHT")),
    sugar: formatMeasurement(readings.find((r) => r.type === "BLOOD_SUGAR")),
    spo2: formatMeasurement(readings.find((r) => r.type === "OXYGEN_SATURATION")),
  };
}
