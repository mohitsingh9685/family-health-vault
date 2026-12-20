import { setTimeout as delay } from "node:timers/promises";

const secret = process.env.BILLING_CRON_SECRET;
if (!secret || secret.length < 32) throw new Error("Set a staging billing secret of at least 32 characters");

while (true) {
  try {
    const response = await fetch("http://family:3000/api/cron/billing-renewals", {
      headers: { Authorization: "Bearer " + secret },
      signal: AbortSignal.timeout(60_000),
      redirect: "error",
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    console.info(new Date().toISOString(), "Staging renewals", await response.json());
  } catch (error) {
    console.error(new Date().toISOString(), "Staging renewal request failed", error.message);
  }
  await delay(60_000);
}
