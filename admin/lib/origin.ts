// A different port on localhost is still same-site, so check the full origin.
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || !URL.canParse(origin)) return false;
  const url = new URL(origin);
  if (url.origin !== origin || request.headers.get("host") !== url.host) return false;
  if (process.env.ADMIN_ORIGIN) {
    return origin === process.env.ADMIN_ORIGIN &&
      (process.env.NODE_ENV !== "production" || origin.startsWith("https://"));
  }
  return process.env.NODE_ENV === "development" &&
    (origin === "http://localhost:3001" || origin === "http://127.0.0.1:3001");
}
