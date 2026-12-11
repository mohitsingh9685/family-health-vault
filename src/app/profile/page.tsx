import { redirect } from "next/navigation";

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ familyId?: string | string[] }>;
}) {
  const { familyId } = await searchParams;
  const params = new URLSearchParams({ section: "profile" });
  if (typeof familyId === "string" && familyId) params.set("familyId", familyId);
  redirect(`/settings?${params.toString()}`);
}
