import { redirect } from "next/navigation";
import { auth } from "@/auth";
import ProfileForm from "@/components/profile/profile-form";
import { prisma } from "@/lib/prisma";

export default async function ProfileSetupPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/signin");

  const profile = await prisma.profile.findUnique({
    where: { userId: session.user.id },
    select: { name: true, dateOfBirth: true, gender: true, phone: true },
  });

  return (
    <section className="flex min-h-[calc(100vh-73px)] items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-8">
          <p className="text-sm font-semibold text-teal-700">PROFILE SETUP</p>
          <h1 className="mt-2 text-3xl font-bold text-slate-950">Tell us about yourself</h1>
          <p className="mt-2 text-sm text-slate-500">
            This information helps us personalise your family health vault.
          </p>
        </div>
        <ProfileForm
          username={session.user.username ?? ""}
          mode="setup"
          initialValues={{
            name: profile?.name ?? "",
            dateOfBirth: profile?.dateOfBirth?.toISOString().slice(0, 10) ?? "",
            gender: profile?.gender ?? "",
            phone: profile?.phone ?? "",
          }}
        />
      </div>
    </section>
  );
}
