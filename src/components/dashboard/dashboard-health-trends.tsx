"use client";

import { useState } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight } from "lucide-react";
import type { HealthTrends } from "@/lib/dashboard/get-health-trends";
import styles from "./health-dashboard.module.css";

const metrics = {
  bloodPressure: ["Blood pressure", "mmHg"],
  weight: ["Weight", "kg"],
  bloodSugar: ["Blood sugar", "mg/dL"],
} as const;
type Metric = keyof typeof metrics;
const keys = Object.keys(metrics) as Metric[];

function label(value: number) {
  return value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

export default function DashboardHealthTrends({ familyId, trends }: { familyId: string; trends: HealthTrends }) {
  const [metric, setMetric] = useState<Metric>(() => keys.find(key => trends[key].length) ?? "bloodPressure");
  const [focus, setFocus] = useState<number | null>(null);
  const readings = trends[metric];
  const values = readings.map(r => "systolic" in r ? [r.systolic, r.diastolic] : [r.value]);
  const high = values.reduce((max, pair) => Math.max(max, ...pair), 0);
  const step = Math.max(1, Math.ceil(high / 5));
  const pct = (value: number) => value / (step * 5) * 100;
  const index = Math.min(focus ?? readings.length - 1, readings.length - 1);
  const selected = readings[index];
  const date = (i: number) => new Date(readings[i].measuredAt).toLocaleDateString("en-IN", {
    month: "short", day: "numeric", timeZone: "Asia/Kolkata",
  });
  return <section id="health-trends" className={styles.chart}>
    <div className={styles.top}>
      <h2>Health trends</h2>
      <div className={styles.range}>
        {[7, 30, 90].map(n => <Link key={n} aria-current={n === trends.rangeDays ? "page" : undefined}
          href={`/home?familyId=${familyId}&range=${n}`} scroll={false}>{n}d</Link>)}
      </div>
    </div>
    <div className={styles.tabs}>
      {keys.map(key => <button key={key} aria-pressed={metric === key}
        onClick={() => { setMetric(key); setFocus(null); }}>{metrics[key][0]}</button>)}
    </div>
    {selected ? <>
      <div className={styles.readout}>
        <strong>{values[index].map(label).join("/")} <small>{metrics[metric][1]}</small></strong>
        <p>{date(index)} · {readings.length} {readings.length === 1 ? "reading" : "readings"}</p>
      </div>
      {metric === "bloodPressure" && <div className={styles.legend}><span>Systolic</span><span>Diastolic</span></div>}
      <div className={styles.plot} onMouseLeave={() => setFocus(null)} onBlur={() => setFocus(null)}>
        {[0, 1, 2, 3, 4, 5].map(i => <div className={styles.tick} key={i} style={{ bottom: i * 20 + "%" }}>
          <span>{label(step * i)}</span>
        </div>)}
        <div className={styles.bars}>
          {readings.map((r, i) => <button type="button" key={r.id} onFocus={() => setFocus(i)}
            onMouseEnter={() => setFocus(i)} onClick={() => setFocus(i)}
            aria-label={date(i) + ", " + values[i].map(label).join("/") + " " + metrics[metric][1]}>
            {values[i].map((value, j) => <i key={j} style={{ height: pct(value) + "%" }} />)}
            {(readings.length - 1 - i) % Math.ceil(readings.length / 4) === 0 && <span>{date(i)}</span>}
          </button>)}
        </div>
      </div>
    </> : <Link className={styles.empty} href={`/health-records?familyId=${familyId}`}>
      <Activity size={30} />No {metrics[metric][0].toLowerCase()} readings in the last {trends.rangeDays} days<span>Add health data</span>
    </Link>}
    {trends.omittedReadings > 0 && <p>{trends.omittedReadings} readings need a unit or value review.</p>}
    <Link className={styles.more} href={`/health-trends?familyId=${familyId}&range=${trends.rangeDays}`}>Detailed trends <ArrowUpRight size={15} /></Link>
  </section>;
}
