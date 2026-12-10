import { auth } from "@/auth";
import { getRecoveryEmailStatus, removeRecoveryEmail, requestRecoveryEmail } from "@/lib/auth/account-recovery";
import { recoveryErrorResponse } from "@/lib/auth/recovery-response";
import { readJson, RequestError } from "@/lib/http";
import { removeRecoveryEmailSchema, setRecoveryEmailSchema } from "@/lib/validation/account-recovery";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Unauthorized" }, { status: 401 });
    return Response.json(await getRecoveryEmailStatus(session.user.id));
  } catch (error) { return recoveryErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Unauthorized" }, { status: 401 });
    const result = setRecoveryEmailSchema.safeParse(await readJson(request));
    if (!result.success) throw new RequestError(result.error.issues[0]?.message ?? "Enter a valid recovery email and your current password.");
    const message = await requestRecoveryEmail(session.user.id, result.data.email, result.data.currentPassword);
    return Response.json({ message });
  } catch (error) { return recoveryErrorResponse(error); }
}

export async function DELETE(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) return Response.json({ error: "Unauthorized" }, { status: 401 });
    const result = removeRecoveryEmailSchema.safeParse(await readJson(request));
    if (!result.success) throw new RequestError("Enter your current password.");
    await removeRecoveryEmail(session.user.id, result.data.currentPassword);
    return Response.json({ message: "Recovery email removed. Sign in again." });
  } catch (error) { return recoveryErrorResponse(error); }
}
