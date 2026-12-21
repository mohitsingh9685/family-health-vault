import { prisma } from "@/lib/prisma";
import { firebaseConfiguration } from "@/lib/auth/firebase";
import { requireAdmin } from "../../lib/session";
import { Console } from "../console";
import { CreateAdmin, StaffAdminControls } from "./staff-controls";

export default async function AdminsPage() {
  const admin = await requireAdmin("admins");
  const staff = await prisma.staffAdmin.findMany({
    where: { projectId: firebaseConfiguration().projectId },
    orderBy: { createdAt: "desc" },
    select: { firebaseUid: true, email: true, permissions: true, active: true },
  });
  return (
    <Console section="Admins" admin={admin}>
      <section className="panel detail-block staff-panel">
        <h2>Super admin</h2>
        <p>{admin.email} · Full access</p>
        <p>Use the email reset link on the sign-in page to change your own password.</p>
      </section>
      <section className="panel detail-block staff-panel">
        <h2>Create staff admin</h2>
        <p>Choose a unique email and share the initial password privately. Staff can sign in immediately.</p>
        <CreateAdmin />
      </section>
      <section className="panel detail-block staff-panel">
        <h2>Staff admins</h2>
        {staff.length ? staff.map(person => <StaffAdminControls key={person.firebaseUid} staff={person} />)
          : <p>No staff admins yet.</p>}
      </section>
    </Console>
  );
}
