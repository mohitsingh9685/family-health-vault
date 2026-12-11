import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { readJson, RequestError } from "@/lib/http";
import { firebaseConfigured } from "@/lib/auth/firebase";
import { connectFirebaseAccount } from "@/lib/auth/firebase-accounts";
import { connectIdentitySchema } from "@/lib/validation/identity";
import { recoveryErrorResponse } from "@/lib/auth/recovery-response";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) throw new RequestError("Unauthorized", 401);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: session.user.id }, select: { firebaseUid: true, accountEmail: true } });
    return Response.json({ connected: Boolean(user.firebaseUid), email: user.accountEmail, configured: firebaseConfigured() });
  } catch (error) { return recoveryErrorResponse(error); }
}
export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) throw new RequestError("Unauthorized", 401);
    const input = connectIdentitySchema.safeParse(await readJson(request));
    if (!input.success) throw new RequestError("Enter your email and current password.");
    const result = await connectFirebaseAccount(session.user.id, input.data.email, input.data.currentPassword);
    return Response.json(result, { status: result.verificationRequired ? 202 : 200 });
  } catch (error) { return recoveryErrorResponse(error); }
}
