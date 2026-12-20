import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { storageFilter } from "@/lib/plans";

export async function GET(request: Request) {
  const userId = (await auth())?.user?.id;
  if (!userId) return new Response(null, { status: 401 });
  const familyId = new URL(request.url).searchParams.get("familyId") ?? "";
  const rows = await prisma.$transaction(async tx => {
    const membership = await tx.familyMember.findFirst({
      where: { userId, familyId, family: { plan: { exportIndex: true } } }, select: { id: true },
    });
    if (!membership) return null;
    return tx.medicalRecord.findMany({
      where: { userId, ...storageFilter(familyId), uploadStatus: "UPLOADED" },
      select: { createdAt: true, title: true, type: true, fileSize: true }, orderBy: { createdAt: "desc" },
    });
  }, { isolationLevel: "RepeatableRead" });
  if (!rows) return new Response(null, { status: 403 });
  const csv = rows.map(r => {
    const title = r.title.replace(/[\r\n\t]/g, " ").replace(/^\s*([=+@-])/, "'$1").replaceAll('"', '""');
    return [r.createdAt.toISOString(), '"' + title + '"', r.type, r.fileSize].join(",");
  });
  return new Response(["Uploaded (UTC),Title,Type,Bytes", ...csv].join("\r\n"), { headers: {
    "Content-Type": "text/csv;charset=utf-8", "Content-Disposition": "attachment; filename=report-index.csv",
    "Cache-Control": "private, no-store",
  } });
}
