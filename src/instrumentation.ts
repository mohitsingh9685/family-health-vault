export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "development" || process.env.FHV_TEST_BASE_URL) return;
  const { processDue, simulationEnabled } = await import("./lib/billing");
  if (process.env.FHV_ENVIRONMENT === "staging" || !simulationEnabled()) return;
  const worker = globalThis as typeof globalThis & { billingTimer?: NodeJS.Timeout };
  if (worker.billingTimer) return;
  const tick = () => processDue().catch(() => console.error("Could not process subscription renewals. Retrying next minute."));
  worker.billingTimer = setInterval(tick, 60000);
  worker.billingTimer.unref();
  await tick();
}
