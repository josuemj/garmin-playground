import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Week } from "../api";
import { hours, weekLabel } from "../format";
import { C } from "../theme";
import { axis, axisLine, gridStroke, tipStyle } from "./Tooltip";

const METRICS = {
  km: { label: "Km", get: (w: Week) => w.km, fmt: (v: number) => `${v.toFixed(1)} km` },
  elevation_m: { label: "Desnivel", get: (w: Week) => w.elevation_m, fmt: (v: number) => `${Math.round(v)} m` },
  seconds: { label: "Tiempo", get: (w: Week) => w.seconds / 3600, fmt: (v: number) => hours(v * 3600) },
} as const;
type Key = keyof typeof METRICS;

export default function WeeklyChart({ weeks, highlight, color = C.blue, extra }: { weeks: Week[]; highlight: number; color?: string; extra?: React.ReactNode }) {
  const [k, setK] = useState<Key>("km");
  const m = METRICS[k];
  const data = weeks.map((w) => ({ week: weekLabel(w.week_start), v: m.get(w), sessions: w.sessions }));
  return (
    <div>
      <div className="section-head">
        <h2 className="h2">Volumen semanal</h2>
        {extra}
        <div className="tabs" role="group" aria-label="Métrica">
          {(Object.keys(METRICS) as Key[]).map((key) => (
            <button key={key} className="tab" aria-pressed={k === key} onClick={() => setK(key)}>{METRICS[key].label}</button>
          ))}
        </div>
      </div>
      <div style={{ height: 260 }}>
        <ResponsiveContainer>
          <BarChart data={data} margin={{ top: 8, right: 0, left: -12, bottom: 0 }}>
            <CartesianGrid stroke={gridStroke} vertical={false} />
            <XAxis dataKey="week" {...axis} axisLine={axisLine} interval="preserveStartEnd" minTickGap={24} />
            <YAxis {...axis} axisLine={false} width={48} />
            <Tooltip {...tipStyle} cursor={{ fill: `color-mix(in srgb, ${color} 10%, white)` }}
              formatter={(v, _n, p) => [`${m.fmt(Number(v))} · ${p.payload.sessions} ses.`, m.label]} />
            <Bar dataKey="v" radius={[4, 4, 0, 0]} isAnimationActive animationDuration={400} animationEasing="ease-out">
              {data.map((_, i) => <Cell key={i} fill={color} fillOpacity={i === highlight ? 1 : 0.4} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
