import { logServerError, readJson, requestErrorResponse } from "@/lib/http";

import { NextResponse } from "next/server";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/password";
import { signupSchema } from "@/lib/validation/auth";
import { reservePublicRequest, rateLimitResponse } from "@/lib/auth/public-rate-limit";
import { firebaseEnabled } from "@/lib/auth/firebase";
import { registerFirebaseAccount } from "@/lib/auth/firebase-accounts";
import { firebaseSignupSchema } from "@/lib/validation/identity";
import { recoveryErrorResponse } from "@/lib/auth/recovery-response";

export async function POST(req: Request) {
  try {
    // [Signup UI → Signup API]
    // Request data comes from the browser and must never be trusted.
    const body = await readJson(req);
    if (firebaseEnabled()) {
      const input = firebaseSignupSchema.safeParse(body);
      if (!input.success) return Response.json({ error: input.error.issues[0]?.message ?? "Enter a valid username, email, and password." }, { status: 400 });
      const checkVerification = body.checkVerification === true;
      const allowed = checkVerification
        ? await reservePublicRequest("signup-verification", req, 300, 15)
        : await reservePublicRequest("signup", req, 50, 5);
      if (!allowed) return rateLimitResponse();
      const account = await registerFirebaseAccount(input.data.username, input.data.email, input.data.password, checkVerification);
      return Response.json(account, { status: "verificationRequired" in account ? 202 : 201 });
    }

    // [Signup API → Validation]
    // Validate username/password before touching the database.
    const result = signupSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }

    if (!(await reservePublicRequest("signup", req, 50, 5))) return rateLimitResponse();

    const { username, password } = result.data;

    // [Validation → Prisma]
    // Check whether the username is already registered.
    const existingUser = await prisma.user.findUnique({
      where: {
        username,
      },
    });

    if (existingUser) {
      return NextResponse.json(
        { error: "Username already taken" },
        { status: 409 }
      );
    }

    // [Signup API → Password Security]
    // Never store the user's plain-text password.
    const passwordHash = await hashPassword(password);

    // [Password Security → Prisma]
    // Store only the password hash.
    const user = await prisma.user.create({
      data: {
        username,
        passwordHash,
      },
      select: {
        id: true,
        username: true,
      },
    });

    // [Signup API → Signup UI]
    // Return only the minimum safe account information.
    //
    // Auth.js session creation happens separately in signup/page.tsx.
    return NextResponse.json(user, {
      status: 201,
    });
  } catch (error) {
    if (firebaseEnabled()) return recoveryErrorResponse(error);
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "Username already taken" },
        { status: 409 },
      );
    }

    const invalidRequest = requestErrorResponse(error);
    if (invalidRequest) return invalidRequest;

    // [Signup API → Error Handling]
    // Log the real error server-side without exposing database
    // or implementation details to the client.
    logServerError("Failed to create account:", error);

    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}
