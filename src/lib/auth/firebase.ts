import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

export class FirebaseConfigurationError extends Error {
  constructor() { super("Email authentication is not configured."); this.name = "FirebaseConfigurationError"; }
}
export class FirebaseRequestError extends Error {
  constructor(readonly code: "credentials" | "email_exists" | "limited" | "unavailable" = "unavailable") {
    super("Unable to complete email authentication."); this.name = "FirebaseRequestError";
  }
}

export function firebaseEnabled() { return process.env.AUTH_PROVIDER !== "legacy"; }

export function firebaseConfiguration(env: Readonly<Record<string, string | undefined>> = process.env) {
  const projectId = env.FIREBASE_PROJECT_ID?.trim() ?? "";
  const apiKey = env.FIREBASE_WEB_API_KEY?.trim() ?? "";
  const emulator = env.FIREBASE_AUTH_EMULATOR_HOST;
  if (emulator) {
    // Firebase's emulator accepts unsigned credentials. Never enable it on a
    // deployment or for a real Firebase project, even accidentally.
    if (env.NODE_ENV === "production" || env.VERCEL || !/^demo-[a-z0-9-]+$/.test(projectId) ||
        !/^127\.0\.0\.1:\d{2,5}$/.test(emulator)) throw new FirebaseConfigurationError();
    return { projectId, apiKey: apiKey || "demo-api-key", emulator, clientEmail: "", privateKey: "" };
  }
  const clientEmail = env.FIREBASE_CLIENT_EMAIL?.trim() ?? "";
  const privateKey = (env.FIREBASE_PRIVATE_KEY ?? "").replace(/\\n/g, "\n");
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) ||
      /replace|your-project/.test(projectId) || !/^AIza[A-Za-z0-9_-]{30,}$/.test(apiKey) ||
      !clientEmail.endsWith(`@${projectId}.iam.gserviceaccount.com`) ||
      !privateKey.includes("-----BEGIN PRIVATE KEY-----") || privateKey.includes("replace")) {
    throw new FirebaseConfigurationError();
  }
  return { projectId, apiKey, emulator: undefined, clientEmail, privateKey };
}

export function firebaseConfigured() {
  try { firebaseConfiguration(); return true; } catch { return false; }
}

export function firebaseAuth() {
  const config = firebaseConfiguration();
  const name = "family-health-vault-auth";
  const app = getApps().find((app) => app.name === name) ?? initializeApp({
    projectId: config.projectId,
    ...(config.emulator ? {} : { credential: cert({ projectId: config.projectId, clientEmail: config.clientEmail, privateKey: config.privateKey }) }),
  }, name);
  return getAuth(app);
}

type FirebaseResult = { localId?: string; idToken?: string; email?: string };
async function firebaseRequest(operation: "signUp" | "signInWithPassword" | "sendOobCode" | "update", body: Record<string, unknown>): Promise<FirebaseResult> {
  const config = firebaseConfiguration();
  const base = config.emulator
    ? `http://${config.emulator}/identitytoolkit.googleapis.com/v1`
    : "https://identitytoolkit.googleapis.com/v1";
  try {
    const response = await fetch(`${base}/accounts:${operation}?key=${encodeURIComponent(config.apiKey)}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000), cache: "no-store", redirect: "error",
    });
    const result = await response.json();
    if (!response.ok) {
      const code = typeof result?.error?.message === "string" ? result.error.message.split(" : ")[0] : "";
      if (code === "EMAIL_EXISTS") throw new FirebaseRequestError("email_exists");
      if (["INVALID_LOGIN_CREDENTIALS", "INVALID_PASSWORD", "EMAIL_NOT_FOUND", "USER_DISABLED", "INVALID_ID_TOKEN", "TOKEN_EXPIRED"].includes(code)) throw new FirebaseRequestError("credentials");
      if (["TOO_MANY_ATTEMPTS_TRY_LATER", "RESET_PASSWORD_EXCEED_LIMIT", "QUOTA_EXCEEDED"].includes(code)) throw new FirebaseRequestError("limited");
      throw new FirebaseRequestError();
    }
    if (!result || typeof result !== "object") throw new FirebaseRequestError();
    return result;
  } catch (error) {
    if (error instanceof FirebaseRequestError) throw error;
    // Provider bodies and URLs can contain credentials. Never propagate them.
    throw new FirebaseRequestError();
  }
}

export type FirebaseIdentity = { uid: string; email: string; verified: boolean; authTime: number; idToken: string };
async function checkedIdentity(result: FirebaseResult): Promise<FirebaseIdentity> {
  if (!result.idToken) throw new FirebaseRequestError();
  try {
    const decoded = await firebaseAuth().verifyIdToken(result.idToken, true);
    const account = await firebaseAuth().getUser(decoded.uid);
    if (account.disabled || !account.email || decoded.email?.toLowerCase() !== account.email.toLowerCase()) throw new FirebaseRequestError("credentials");
    return {
      uid: account.uid, email: account.email.toLowerCase(),
      verified: account.emailVerified && decoded.email_verified === true,
      authTime: decoded.auth_time, idToken: result.idToken,
    };
  } catch (error) {
    if (error instanceof FirebaseConfigurationError) throw error;
    throw new FirebaseRequestError("credentials");
  }
}

export async function firebasePasswordSignIn(email: string, password: string) {
  return checkedIdentity(await firebaseRequest("signInWithPassword", { email, password, returnSecureToken: true }));
}

// A verified Firebase user can resume registration if the database write failed
// or a username was taken. Never link accounts merely because emails match.
export async function firebaseCreateOrSignIn(email: string, password: string) {
  try { return await checkedIdentity(await firebaseRequest("signUp", { email, password, returnSecureToken: true })); }
  catch (error) {
    if (!(error instanceof FirebaseRequestError) || error.code !== "email_exists") throw error;
    return firebasePasswordSignIn(email, password);
  }
}

export async function firebaseSendVerification(identity: FirebaseIdentity) {
  await firebaseRequest("sendOobCode", { requestType: "VERIFY_EMAIL", idToken: identity.idToken });
}
export async function firebaseSendPasswordReset(email: string) {
  await firebaseRequest("sendOobCode", { requestType: "PASSWORD_RESET", email });
}
export async function firebaseChangePassword(identity: FirebaseIdentity, password: string) {
  await firebaseRequest("update", { idToken: identity.idToken, password, returnSecureToken: true });
  // The provider revokes tokens on a password change. Explicit revocation also
  // covers previously issued app sessions; the database version is a second gate.
  await firebaseAuth().revokeRefreshTokens(identity.uid);
}
export async function firebaseSession(identity: FirebaseIdentity) {
  if (!identity.verified) throw new FirebaseRequestError("credentials");
  return firebaseAuth().createSessionCookie(identity.idToken, { expiresIn: 14 * 24 * 60 * 60 * 1000 });
}
export async function firebaseSessionValid(cookie: string, uid: string) {
  try {
    const token = await firebaseAuth().verifySessionCookie(cookie, true);
    return token.uid === uid && token.email_verified === true;
  } catch { return false; }
}
