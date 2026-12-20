"use client";

import { useState } from "react";

type Point = { label: string; users: number; families: number };

export function Growth({ history }: { history: Point[] }) {
  const [months, setMonths] = useState(6);
  const [focus, setFocus] = useState<number | null>(null);
  const points = history.slice(-months);
  const last = months - 1;
  const maximum = Math.max(points[last].users, points[last].families, 1);
  const step = Math.ceil(maximum / 4);
  const ticks = Math.max(2, Math.ceil(maximum / step));
  const height = (n: number) => 100 - n / (ticks * step) * 100;

  return (
    <section className="panel growth">
      <div className="panel-top">
        <h2>Account growth</h2>
        <select aria-label="Date range" value={months} onChange={event => {
          setMonths(Number(event.target.value));
          setFocus(null);
        }}>
          {[3, 6, 12].map(n => <option key={n} value={n}>Last {n} months</option>)}
        </select>
      </div>
      <div className="key"><span><i />Users</span><span><i />Families</span></div>
      <div className="plot" onMouseLeave={() => setFocus(null)} onBlur={() => setFocus(null)}>
        {Array.from({ length: ticks + 1 }, (_, i) =>
          <div key={i} className="tick" style={{ top: (i / ticks * 100) + "%" }}><span>{(ticks - i) * step}</span></div>
        )}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id="water" x2="0" y2="1">
              <stop stopColor="#17b19f" stopOpacity=".22" />
              <stop offset="1" stopColor="#17b19f" stopOpacity=".01" />
            </linearGradient>
          </defs>
          {(["users", "families"] as const).map(key => {
            const d = points.map((p, i) => (i === 0 ? "M" : "L") + i * 100 / last + " " + height(p[key])).join(" ");
            return (
              <g key={key}>
                {key === "users" && <path fill="url(#water)" d={d + " L100 100 L0 100 Z"} />}
                <path fill="none" stroke={key === "users" ? "var(--sea)" : "var(--lilac)"}
                  strokeWidth="2.6" vectorEffect="non-scaling-stroke" d={d} />
              </g>
            );
          })}
        </svg>
        {points.map((p, i) => (
          <button key={p.label} className="point" style={{ left: (i * 100 / last) + "%", width: i === 0 || i === last ? "30px" : (100 / last) + "%" }}
            onMouseEnter={() => setFocus(i)} onClick={() => setFocus(i)} onFocus={() => setFocus(i)}
            onKeyDown={event => { if (event.key === "Escape") setFocus(null); }}
            aria-label={`${p.label}, ${p.users} users, ${p.families} families`}>
            <i style={{ top: height(p.users) + "%" }} /><i style={{ top: height(p.families) + "%" }} />
            {(months < 12 || i % 2 === 0) && <span className="x-label">{p.label.slice(0, 3)}</span>}
            {focus === i && <span className={`tip ${i < last / 2 ? "start" : "end"}`}>
              {p.label}<b>Users <span>{p.users}</span></b><b>Families <span>{p.families}</span></b>
            </span>}
          </button>
        ))}
      </div>
    </section>
  );
}
