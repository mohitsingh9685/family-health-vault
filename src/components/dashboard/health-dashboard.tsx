import styles from "./health-dashboard.module.css";

import Link from "next/link";
import {
  ArrowUpRight, Plus,
  CalendarDays,
  Droplets,
  FileText,
  HeartPulse,
  Scale,
  Wind,
} from "lucide-react";

import DashboardHealthTrends from "@/components/dashboard/dashboard-health-trends";
import AppNavigation from "@/components/layout/app-navigation";
import {
  formatAppointmentDate,
  formatAppointmentTime,
  type getUpcomingAppointments,
} from "@/lib/appointments";
import type { getFamilyOverview } from "@/lib/dashboard/get-family-overview";
import type { HealthTrends } from "@/lib/dashboard/get-health-trends";

type FamilyOverview = Awaited<ReturnType<typeof getFamilyOverview>>;
type UpcomingAppointments = Awaited<
  ReturnType<typeof getUpcomingAppointments>
>;

type RecentRecord = {
  id: string;
  title: string;
  type: string;
  createdAt: Date;
  user: {
    username: string;
    profile: {
      name: string;
    } | null;
  };
};

type HealthDashboardProps = {
  familyId: string;
  familyName: string;
  plan: { name: string; members: number; storageMB: number };
  bytes: number;
  familyRole: "OWNER" | "MEMBER";
  userName: string;
  latestVitals: {
    bloodPressure: string;
    weight: string;
    sugar: string;
    spo2: string;
  };
  familyOverview: FamilyOverview;
  trends: HealthTrends;
  upcomingAppointments: UpcomingAppointments;
  recentMedicalRecords: RecentRecord[];
};

function relativeUpdateLabel(date: Date | null) {
  if (!date) return "No shared data";

  const elapsedDays = Math.floor(
    (Date.now() - date.getTime()) / (24 * 60 * 60 * 1000),
  );

  if (elapsedDays <= 0) return "Today";
  if (elapsedDays === 1) return "Yesterday";
  if (elapsedDays < 7) return `${elapsedDays} days ago`;

  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
  }).format(date);
}

function changeLabel(values: number[], unit: string) {
  if (values.length < 2) return "Latest reading";

  const difference = values.at(-1)! - values.at(-2)!;

  if (Math.abs(difference) < 0.01) return "No change";

  return `${difference > 0 ? "↑" : "↓"} ${Math.abs(difference).toFixed(1)} ${unit} between charted readings`;
}

export default function HealthDashboard({
  familyId,
  familyName, plan, bytes,
  familyRole,
  userName,
  latestVitals,
  familyOverview,
  trends,
  upcomingAppointments,
  recentMedicalRecords,
}: HealthDashboardProps) {
  const latestBloodPressures = trends.bloodPressure.slice(-2);
  const vitalCards = [
    {
      title: "Blood pressure",
      value: latestVitals.bloodPressure,
      note:
        trends.bloodPressure.length >= 2
          ? `Previous ${latestBloodPressures[0].systolic}/${latestBloodPressures[0].diastolic} mmHg`
          : "Latest reading",
      icon: HeartPulse,
      color: "text-rose-600",
      background: "bg-rose-50",
    },
    {
      title: "Weight",
      value: latestVitals.weight,
      note: changeLabel(
        trends.weight.map((measurement) => measurement.value), "kg",
      ),
      icon: Scale,
      color: "text-slate-600",
      background: "bg-slate-100",
    },
    {
      title: "Blood sugar",
      value: latestVitals.sugar,
      note: changeLabel(
        trends.bloodSugar.map((measurement) => measurement.value), "mg/dL",
      ),
      icon: Droplets,
      color: "text-sky-600",
      background: "bg-sky-50",
    },
    {
      title: "Oxygen saturation",
      value: latestVitals.spo2,
      note: "Latest reading",
      icon: Wind,
      color: "text-teal-700",
      background: "bg-teal-50",
    },
  ];

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-950">
      <AppNavigation
        familyId={familyId}
        familyName={familyName}
        familyRole={familyRole}
        memberCount={familyOverview.length}
      />

      <div className={styles.workspace}>
        <header className={styles.welcome}>
          <div>
            <p>{familyName} · {new Intl.DateTimeFormat("en-IN", {
              weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata",
            }).format(new Date())}</p>
            <h1>Good to see you, {userName}</h1>
          </div>
          <div className={styles.actions}>
            <Link href={`/appointments?familyId=${familyId}`}><CalendarDays size={16} />Appointments</Link>
            <Link href={`/health-records?familyId=${familyId}`}><Plus size={17} />Add health data</Link>
          </div>
        </header>
        <div className={styles.grid}>
          <section className={styles.vitals} aria-label="Your latest vitals">
            {vitalCards.map(({ title, value, icon: Icon, note, background, color }) => {
              const [number, ...unit] = value.split(" ");
              return <article key={title}>
                <div><span className={`${background} ${color}`}><Icon size={17} /></span>{title}</div>
                <strong>{number} <small>{unit.join(" ")}</small></strong>
                <p>{value === "--" ? "No reading yet" : note}</p>
              </article>;
            })}
          </section>
          <DashboardHealthTrends key={familyId} familyId={familyId} trends={trends} />
          <section className={styles.capacity}>
            <div className={styles.top}>
              <h2>Family plan</h2>
              <Link href={`/subscription?familyId=${familyId}`}>{plan.name}<ArrowUpRight size={16} /></Link>
            </div>
            {[
              { label: "Shared storage", used: bytes / 1048576, max: plan.storageMB, unit: " MB" },
              { label: "Family members", used: familyOverview.length, max: plan.members, unit: "" },
            ].map(({ label, used, max, unit }) => (
              <div className={styles.meter} key={label}>
                <p>{label}</p>
                <strong>{used > 0 && used < 0.01 ? "<0.01" : used.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                  <small> / {max.toLocaleString("en-IN")}{unit}</small></strong>
                <div><span style={{ width: Math.min(100, used / max * 100) + "%" }} /></div>
              </div>
            ))}
          </section>
          <section className={styles.visits}>
            <div className={styles.top}>
              <h2>Upcoming appointments</h2>
              <Link href={`/appointments?familyId=${familyId}`} aria-label="View all appointments"><ArrowUpRight size={19} /></Link>
            </div>
            {!upcomingAppointments.length && <Link className={styles.empty} href={`/appointments?familyId=${familyId}`}>
              <CalendarDays size={24} />No upcoming appointments<span>Schedule a visit</span>
            </Link>}
            {upcomingAppointments.map(visit => (
              <Link key={visit.id} href={`/appointments?familyId=${familyId}`} className={styles.row}>
                <CalendarDays size={19} />
                <div>
                  <strong>{visit.hospitalName}</strong>
                  <p>{visit.patient.profile?.name || visit.patient.username} {visit.doctorName && "· " + visit.doctorName}</p>
                  <p>{formatAppointmentDate(visit.appointmentDate, visit.timeZone)} · {formatAppointmentTime(visit.appointmentDate, visit.timeZone)}</p>
                </div>
              </Link>
            ))}
          </section>
          <section className={styles.members}>
            <div className={styles.top}>
              <h2>Family health overview</h2>
              <Link href={`/family/${familyId}`}>Open family <ArrowUpRight size={16} /></Link>
            </div>
            {familyOverview.map(member => <div className={styles.row} key={member.id}>
              <span>{member.name.charAt(0).toUpperCase()}</span>
              <div>
                <strong>{member.name}</strong>
                {member.lastUpdatedAt && <p>BP {member.vitals.bloodPressure} · Weight {member.vitals.weight} · SpO₂ {member.vitals.spo2}</p>}
              </div>
              <small>{relativeUpdateLabel(member.lastUpdatedAt)}</small>
            </div>)}
          </section>
          <section className={styles.records}>
            <div className={styles.top}>
              <h2>Recent records</h2>
              <Link href={`/health-records?familyId=${familyId}`} aria-label="View all records"><ArrowUpRight size={19} /></Link>
            </div>
            {!recentMedicalRecords.length && <Link className={styles.empty} href={`/health-records?familyId=${familyId}`}>
              <FileText size={22} />No medical records yet<span>Add a record</span>
            </Link>}
            {recentMedicalRecords.slice(0, 3).map(record =>
              <a key={record.id} className={styles.row} href={`/api/medical-records/${record.id}/view`} target="_blank" rel="noreferrer">
                <FileText size={19} />
                <div><strong>{record.title}</strong>
                  <p>{record.user.profile?.name || record.user.username} · {record.type.replaceAll("_", " ")}</p>
                </div>
                <small>{record.createdAt.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</small>
              </a>)}
          </section>
        </div>
      </div>
    </div>
  );
}
