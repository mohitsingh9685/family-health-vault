import { prisma } from "@/lib/prisma";
import { usernameSchema } from "@/lib/validation/username";
import { rateLimitResponse, reservePublicRequest } from "@/lib/auth/public-rate-limit";
import { logServerError } from "@/lib/http";

export async function GET(request: Request) {
  const parsed = usernameSchema.safeParse(new URL(request.url).searchParams.get("username"));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid username" }, { status: 400 });
  try {
    if (!(await reservePublicRequest("username-availability", request, 600, 60))) return rateLimitResponse();
    const user = await prisma.user.findUnique({ where: { username: parsed.data }, select: { id: true } });
    return Response.json({ username: parsed.data, available: !user }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logServerError("Username availability check failed", error);
    return Response.json({ error: "Unable to check username right now" }, { status: 503 });
  }
}
