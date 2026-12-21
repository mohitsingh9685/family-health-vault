import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";

import { prisma } from "@/lib/prisma";
import { rateLimitKey, reserveAttempt } from "@/lib/auth/rate-limit";
import { hashPassword, verifyPassword } from "@/lib/password";
import { loginSchema } from "@/lib/validation/auth";
import { reservePublicRequest } from "@/lib/auth/public-rate-limit";
import { firebaseAuth, firebasePasswordSignIn, firebaseSession, firebaseSessionValid, FirebaseRequestError } from "@/lib/auth/firebase";

// Unknown users still perform one real bcrypt comparison, reducing the username
// enumeration signal created by returning before password verification.
const dummyPasswordHash = hashPassword(
  "family-health-vault-invalid-credential",
);

// Auth.js exposes this safe code to the browser without revealing whether
// the requested username exists or which request limit was reached.
class SignInRateLimited extends CredentialsSignin {
  code = "rate_limited";
}
class SignInUnavailable extends CredentialsSignin { code = "provider_unavailable"; }

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { maxAge: 14 * 24 * 60 * 60 },
  providers: [
    Credentials({
      // [Login API] Defines the credentials accepted by Auth.js.
      credentials: {
        username: {},
        password: {},
      },

      async authorize(credentials, request) {
        const result = loginSchema.safeParse(credentials);

        if (!result.success) {
          return null;
        }

        const { username, password } = result.data;
        if (!(await reservePublicRequest("login", request, 300, 30))) {
          throw new SignInRateLimited();
        }
        const key = rateLimitKey("login", username);

        if (!(await reserveAttempt(key, 10, 15 * 60 * 1000))) {
          throw new SignInRateLimited();
        }

        // [Prisma] Find the normalized account stored in PostgreSQL.
        const user = await prisma.user.findUnique({
          where: username.includes("@") ? { accountEmail: username } : { username },
        });

        if (user?.suspendedAt) return null;

        if (user?.firebaseUid) {
          // Both sign-in aliases share the account limit. Never fall back to an
          // old local hash when a provider owns this account's password.
          if (!(await reserveAttempt(rateLimitKey("firebase-login", user.id), 10, 15 * 60 * 1000))) throw new SignInRateLimited();
          try {
            const providerUser = await firebaseAuth().getUser(user.firebaseUid);
            if (!providerUser.email || !providerUser.emailVerified || providerUser.disabled) return null;
            const identity = await firebasePasswordSignIn(providerUser.email, password);
            if (!identity.verified || identity.uid !== user.firebaseUid) return null;
            const sessionCookie = await firebaseSession(identity);
            if (user.accountEmail !== identity.email) await prisma.user.update({ where: { id: user.id }, data: { accountEmail: identity.email } });
            await prisma.loginRateLimit.deleteMany({ where: { key: { in: [key, rateLimitKey("firebase-login", user.id)] } } });
            return { id: user.id, username: user.username, name: user.username, sessionVersion: user.sessionVersion,
              firebaseUid: identity.uid, firebaseSession: sessionCookie };
          } catch (error) {
            if (error instanceof FirebaseRequestError && error.code === "credentials") return null;
            throw new SignInUnavailable();
          }
        }

        const passwordMatches = await verifyPassword(
          password,
          user?.passwordHash ?? (await dummyPasswordHash),
        );

        if (!user || !passwordMatches) {
          return null;
        }

        await prisma.loginRateLimit.deleteMany({ where: { key } });

        // [Auth.js] Pass the database user ID into the authenticated user.
        return {
          id: user.id,
          username: user.username,
          name: user.username,
          sessionVersion: user.sessionVersion,
        };
      },
    }),
  ],

  callbacks: {
    // [Auth.js JWT] Persist the database user ID in the JWT.
    async jwt({ token, user }) {
      if (user) {
        if (!Number.isInteger(user.sessionVersion)) return null;
        token.id = user.id;
        token.username = user.username;
        delete token.email;
        token.sessionVersion = user.sessionVersion!;
        token.firebaseUid = user.firebaseUid;
        token.firebaseSession = user.firebaseSession;
      } else {
        // Check every session read, including server pages and the session API.
        // Tokens issued before versioning was introduced must sign in again.
        if (!token.id || !Number.isInteger(token.sessionVersion)) return null;
        const account = await prisma.user.findUnique({
          where: { id: token.id },
          select: { sessionVersion: true, username: true, firebaseUid: true, suspendedAt: true },
        });
        if (!account || account.suspendedAt || account.sessionVersion !== token.sessionVersion) return null;
        if (account.firebaseUid && (token.firebaseUid !== account.firebaseUid || !token.firebaseSession ||
            !(await firebaseSessionValid(token.firebaseSession, account.firebaseUid)))) return null;
        if (!account.firebaseUid && token.firebaseUid) return null;
        token.username = account.username;
      }

      return token;
    },

    // [Auth.js Session] Expose the database user ID to server-side code.
    async session({ session, token }) {
      if (session.user && token.id) {
        return {
          ...session,
          user: {
            id: token.id,
            username: token.username,
            name: session.user.name,
            image: session.user.image,
          },
        };
      }

      return session;
    },
  },
});
