import { formatVitals } from "@/lib/measurements";
import { latestMeasurements } from "./latest-measurements";

export async function getUserVitals(userId: string) {
  return formatVitals(await latestMeasurements([userId], userId));
}
