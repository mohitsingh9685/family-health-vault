import Link from "next/link";
import { connection } from "next/server";
import SignupForm from "@/components/auth/signup-form";
import { firebaseConfigured, firebaseEnabled } from "@/lib/auth/firebase";

export default async function SignupPage() {
  await connection();
  const requiresEmail = firebaseEnabled();
  if (!requiresEmail || firebaseConfigured()) {
    return <SignupForm requiresEmail={requiresEmail} />;
  }

  return (
    <section className="mx-auto max-w-md px-6 py-20 text-center">
      <h1 className="text-3xl font-bold text-slate-950">Sign-up is temporarily unavailable</h1>
      <p className="mt-4 text-slate-600">
        Email registration is being set up. If you already have an account, you can still sign in with your username and password.
      </p>
      <Link href="/signin" className="mt-6 inline-block font-semibold text-teal-700">Go to sign in</Link>
    </section>
  );
}
