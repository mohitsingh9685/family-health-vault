import { redirect } from "next/navigation";

export default async function LegacyMedicalRecordsPage({
  searchParams,
}: {
  searchParams: Promise<{ familyId?: string | string[] }>;
}) {
  const { familyId } = await searchParams;
  const query = new URLSearchParams();
  if (typeof familyId === "string" && familyId) query.set("familyId", familyId);

  redirect(`/health-records${query.size ? `?${query.toString()}` : ""}`);
}
