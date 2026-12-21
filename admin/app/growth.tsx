"use client";

import { useState } from "react";

type Point = { label: string; users: number; families: number };

function totals(point: Point) {
  return `${point.users} ${point.users === 1 ? "user" : "users"} · ${point.families} ${point.families === 1 ? "family" : "families"}`;
}

export function Growth({ history, daily }: { history: Point[]; daily: Point[] }) {
  const [range, setRange] = useState("14d");
  const [focus, setFocus] = useState<number | null>(null);
  const [metric, setMetric] = useState<"users" | "families">("users");
  const days = range.endsWith("d");
  const points = (days ? daily : history).slice(-parseInt(range));
  const latest = points[points.length - 1];
  const divisions = Math.min(4, Math.max(1, latest[metric]));
  const step = Math.ceil((latest[metric] || 1) / divisions);
  const current = points[focus ?? points.length - 1] ?? latest;
  const frequency = Math.ceil(points.length / 5);
  return (
    <section className="panel growth">
      <div className="panel-top">
        <h2>Account growth</h2>
        <select aria-label="Date range" value={range} onChange={event => {
          setRange(event.target.value);
          setFocus(null);
        }}>
          {[7, 14, 30].map(n => <option key={n} value={n + "d"}>Last {n} days</option>)}
          {[3, 6, 12].map(n => <option key={n} value={n + "m"}>Last {n} months</option>)}
        </select>
      </div>
      <div className="growth-controls">
        {(["users", "families"] as const).map(key => (
          <button key={key} aria-pressed={metric === key} onClick={() => setMetric(key)}>
            {key === "users" ? "Users" : "Families"}
          </button>
        ))}
        <span>{current.label} · {totals(current)}</span>
      </div>
      <div className="plot" onMouseLeave={() => setFocus(null)} onBlur={() => setFocus(null)}>
        {Array.from({ length: divisions + 1 }, (_, i) =>
          <div key={i} className="tick" style={{ top: (i * 100 / divisions) + "%" }}><span>{(divisions - i) * step}</span></div>
        )}
        <div className="growth-bars">
          {points.map((p, i) => (
            <button key={p.label} onMouseEnter={() => setFocus(i)} onClick={() => setFocus(i)}
              onFocus={() => setFocus(i)} onKeyDown={event => { if (event.key === "Escape") setFocus(null); }}
              aria-label={`${p.label}, ${totals(p)}`}>
              <i style={{ height: p[metric] / (divisions * step) * 100 + "%" }} />
              {i % frequency === 0 && <span>{days ? p.label : p.label.slice(0, 3)}</span>}
              {focus === i && <b>{p[metric]}</b>}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
