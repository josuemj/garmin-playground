import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SeriesPoint } from "../api";
import { hours, periodLabel, type Granularity } from "../format";
import Tabs from "./Tabs";
import { useChartTheme } from "./Tooltip";

const METRICS = {
  km: { label: "Km", get: (m: SeriesPoint) => m.km, fmt: (v: number) => `${v.toFixed(1)} km` },
  elevation_m: { label: "Desnivel", get: (m: SeriesPoint) => m.elevation_m, fmt: (v: number) => `${Math.round(v)} m` },
  seconds: { label: "Tiempo", get: (m: SeriesPoint) => m.seconds / 3600, fmt: (v: number) => hours(v * 3600) },
  sessions: { label: "Sesiones", get: (m: SeriesPoint) => m.sessions, fmt: (v: number) => `${v} ses.` },
} as const;
export type MetricKey = keyof typeof METRICS;
const TITLE = { week: "Por semana", month: "Por mes", year: "Por año" };

export default function PeriodChart({ data, g, color, initial = "km", extra, selected, onSelect }: {
  data: SeriesPoint[]; g: Granularity; color: string; initial?: MetricKey; extra?: React.ReactNode;
  /** inicio del periodo elegido (si se pasa `onSelect`, clicar una barra lo cambia) */
  selected?: string; onSelect?: (start: string) => void;
}) {
  const { axis, axisLine, gridStroke, tipStyle } = useChartTheme();
  const [k, setK] = useState<MetricKey>(initial);
  const [hover, setHover] = useState<number | null>(null);
  const m = METRICS[k];
  const rows = data.map((d) => ({ label: periodLabel(g, d.start), v: m.get(d), sessions: d.sessions }));
  // resalta el periodo en curso (o el último con datos si el actual aún está vacío)
  let hi = rows.length - 1;
  if (hi >= 0 && rows[hi].sessions === 0) hi = Math.max(0, rows.map((r) => r.sessions > 0).lastIndexOf(true));
  const sel = selected != null ? data.findIndex((d) => d.start === selected) : -1;
  if (sel >= 0) hi = sel; // con un periodo elegido, ese es el resaltado en reposo
  return (
    <div>
      <div className="section-head">
        <h2 className="h2">{TITLE[g]}</h2>
        {extra}
        <Tabs label="Métrica" value={k} onChange={setK} items={(Object.keys(METRICS) as MetricKey[]).map((key) => [key, METRICS[key].label])} />
      </div>
      <div style={{ height: 280 }}>
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 8, right: 0, left: -12, bottom: 0 }} style={onSelect ? { cursor: "pointer" } : undefined}
            onClick={(s) => { const i = s?.activeTooltipIndex != null ? Number(s.activeTooltipIndex) : -1; if (onSelect && data[i]) onSelect(data[i].start); }} onMouseMove={(s) => setHover(s?.activeTooltipIndex != null ? Number(s.activeTooltipIndex) : null)} onMouseLeave={() => setHover(null)}>
            <CartesianGrid stroke={gridStroke} vertical={false} />
            <XAxis dataKey="label" {...axis} axisLine={axisLine} interval="preserveStartEnd" minTickGap={g === "week" ? 22 : 18} />
            <YAxis {...axis} axisLine={false} width={48} allowDecimals={false} />
            <Tooltip {...tipStyle} cursor={{ fill: `${color}26` }} formatter={(v, _n, p) => [`${m.fmt(Number(v))} · ${p.payload.sessions} ses.`, m.label]} />
            <Bar dataKey="v" radius={[5, 5, 0, 0]} animationDuration={400} animationEasing="ease-out">
              {rows.map((_, i) => <Cell key={i} fill={color} fillOpacity={sel >= 0 ? (i === sel ? 1 : i === hover ? 0.78 : 0.45) : i === (hover ?? hi) ? 1 : 0.5} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
