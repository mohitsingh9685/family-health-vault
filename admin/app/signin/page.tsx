import { redirect } from "next/navigation";
import { currentAdmin } from "../../lib/session";
import { SignInForm } from "./sign-in-form";

export default async function SignInPage() {
  if (await currentAdmin()) redirect("/");
  return (
    <>
      <h1>Admin sign-in</h1>
      <p className="intro">
        {process.env.FIREBASE_AUTH_EMULATOR_HOST
          ? "Temporary login. Changes affect the local database."
          : "Use your authorized account to access the console."}
      </p>
      <SignInForm />
    </>
  );
}
