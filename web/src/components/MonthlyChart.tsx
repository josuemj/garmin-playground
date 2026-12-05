import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MonthPoint } from "../api";
import { hours, monthLabel } from "../format";
import { axis, axisLine, gridStroke, tipStyle } from "./Tooltip";

const METRICS = {
  km: { label: "Km", get: (m: MonthPoint) => m.km, fmt: (v: number) => `${v.toFixed(1)} km` },
  elevation_m: { label: "Desnivel", get: (m: MonthPoint) => m.elevation_m, fmt: (v: number) => `${Math.round(v)} m` },
  seconds: { label: "Tiempo", get: (m: MonthPoint) => m.seconds / 3600, fmt: (v: number) => hours(v * 3600) },
  sessions: { label: "Sesiones", get: (m: MonthPoint) => m.sessions, fmt: (v: number) => `${v} ses.` },
} as const;
export type MetricKey = keyof typeof METRICS;

export default function MonthlyChart({ data, color, initial = "km" }: { data: MonthPoint[]; color: string; initial?: MetricKey }) {
  const [k, setK] = useState<MetricKey>(initial);
  const m = METRICS[k];
  const rows = data.map((d) => ({ month: monthLabel(d.month), v: m.get(d), sessions: d.sessions }));
  const max = Math.max(...rows.map((r) => r.v), 0);
  return (
    <div>
      <div className="section-head">
        <h2 className="h2">Por mes</h2>
        <div className="tabs" role="group" aria-label="Métrica">
          {(Object.keys(METRICS) as MetricKey[]).map((key) => (
            <button key={key} className="tab" aria-pressed={k === key} onClick={() => setK(key)}>{METRICS[key].label}</button>
          ))}
        </div>
      </div>
      <div style={{ height: 280 }}>
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 8, right: 0, left: -12, bottom: 0 }}>
            <CartesianGrid stroke={gridStroke} vertical={false} />
            <XAxis dataKey="month" {...axis} axisLine={axisLine} interval="preserveStartEnd" minTickGap={18} />
            <YAxis {...axis} axisLine={false} width={48} />
            <Tooltip {...tipStyle} cursor={{ fill: `color-mix(in srgb, ${color} 10%, white)` }} formatter={(v, _n, p) => [`${m.fmt(Number(v))} · ${p.payload.sessions} ses.`, m.label]} />
            <Bar dataKey="v" radius={[5, 5, 0, 0]} animationDuration={400} animationEasing="ease-out">
              {rows.map((r, i) => <Cell key={i} fill={color} fillOpacity={max && r.v === max ? 1 : 0.55} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
