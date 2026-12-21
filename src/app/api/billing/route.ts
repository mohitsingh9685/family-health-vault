import { billingAction } from "@/lib/billing";
import { auth } from "@/auth";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return new Response(null, { status: 401 });
  const origin = request.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== request.headers.get("host") ||
      !origin.startsWith(process.env.NODE_ENV === "production" ? "https://" : "http://"))
    return new Response(null, { status: 403 });
  return billingAction(request, { ownerId: session.user.id });
}
