import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { api, type ActivityFilters, type Summary } from "../api";
import { GRANULARITIES, hours, monthName, monthRange, pctDelta, speedLabel, ymd, type Granularity } from "../format";

type Period = { mode: Granularity; y: number; m: number; mon: string };
const addDays = (iso: string, n: number) => { const d = new Date(iso + "T00:00"); d.setDate(d.getDate() + n); return ymd(d); };
const mondayOf = (d: Date) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)); return ymd(x); };

const range = (p: Period) =>
  p.mode === "year" ? { from: `${p.y}-01-01`, to: `${p.y}-12-31` } : p.mode === "week" ? { from: p.mon, to: addDays(p.mon, 6) } : monthRange(p.y, p.m);
function label(p: Period): string {
  const today = ymd(new Date()), live = range(p).to >= today ? " (en curso)" : "";
  if (p.mode === "year") return `${p.y}${live}`;
  if (p.mode === "week") { const d = new Date(p.mon + "T00:00"); return `Semana del ${d.getDate()} ${monthName(d.getMonth() + 1, false)}${live}`; }
  return `${monthName(p.m)} ${p.y}${live}`;
}

function Picker({ value, onChange, years, color }: { value: Period; onChange: (p: Period) => void; years: number[]; color: string }) {
  if (value.mode === "week") {
    return (
      <div className="picker weekp" style={{ ["--c" as string]: color }}>
        <button className="btn sq" onClick={() => onChange({ ...value, mon: addDays(value.mon, -7) })} aria-label="Semana anterior"><ChevronLeft size={16} /></button>
        <span className="mono">{label({ ...value }).replace(" (en curso)", "")}</span>
        <button className="btn sq" onClick={() => onChange({ ...value, mon: addDays(value.mon, 7) })} aria-label="Semana siguiente"><ChevronRight size={16} /></button>
      </div>
    );
  }
  return (
    <div className="picker" style={{ ["--c" as string]: color }}>
      {value.mode === "month" && (
        <select value={value.m} onChange={(e) => onChange({ ...value, m: Number(e.target.value) })} aria-label="Mes">
          {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{monthName(i + 1)}</option>)}
        </select>
      )}
      <select value={value.y} onChange={(e) => onChange({ ...value, y: Number(e.target.value) })} aria-label="Año">
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </div>
  );
}

const ROWS: { key: string; label: string; get: (s: Summary) => number; fmt: (v: number, s: Summary, type: string) => string; delta: boolean }[] = [
  { key: "seconds", label: "Tiempo", get: (s) => s.seconds, fmt: (v) => hours(v), delta: true },
  { key: "km", label: "Distancia", get: (s) => s.km, fmt: (v) => `${v.toFixed(1)} km`, delta: true },
  { key: "elevation_m", label: "Desnivel +", get: (s) => s.elevation_m, fmt: (v) => `${Math.round(v)} m`, delta: true },
  { key: "sessions", label: "Sesiones", get: (s) => s.sessions, fmt: (v) => String(v), delta: true },
  { key: "speed", label: "Ritmo / vel. media", get: (s) => s.avg_speed ?? 0, fmt: (_v, s, t) => (s.avg_speed ? speedLabel(t, s.avg_speed) : "—"), delta: false },
];

/** Compara dos periodos completos (por defecto los dos últimos) del modo que se elija: semana, mes o año. */
export default function Compare({ g, filters, years, last, color, emphasize, paceType }: {
  g: Granularity; filters: ActivityFilters; years: number[]; last: { y: number; m: number }; color: string; emphasize: string; paceType: string;
}) {
  const prevM = last.m === 1 ? { y: last.y - 1, m: 12 } : { y: last.y, m: last.m - 1 };
  const lastWeek = addDays(mondayOf(new Date()), -7); // última semana completa
  const defaults = (mode: Granularity): [Period, Period] => mode === "week"
    ? [{ mode, ...last, mon: lastWeek }, { mode, ...last, mon: addDays(lastWeek, -7) }]
    : mode === "year" ? [{ mode, ...last, mon: lastWeek }, { mode, y: last.y - 1, m: last.m, mon: lastWeek }]
    : [{ mode, ...last, mon: lastWeek }, { mode, ...prevM, mon: lastWeek }];
  const [mode, setMode] = useState<Granularity>(g);
  const [[a, b], setPair] = useState<[Period, Period]>(defaults(g));
  const change = (m: Granularity) => { setMode(m); setPair(defaults(m)); };
  const usePeriod = (p: Period) => useQuery({ queryKey: ["summary", "cmp", filters, p], queryFn: () => api.summary({ ...filters, date_from: range(p).from, date_to: range(p).to }) });
  const sa = usePeriod(a), sb = usePeriod(b);

  const rows = [...ROWS].sort((x, y) => (x.key === emphasize ? -1 : y.key === emphasize ? 1 : 0));
  return (
    <div className="card">
      <div className="section-head">
        <h2 className="h2">Comparar períodos</h2>
        <div className="tabs" role="group" aria-label="Tipo de período">
          {GRANULARITIES.map(([k, l]) => <button key={k} className="tab" aria-pressed={mode === k} onClick={() => change(k)}>{l}</button>)}
        </div>
      </div>
      <div className="cmp">
        <div className="cmp-head"><span /><Picker value={a} onChange={(p) => setPair([p, b])} years={years} color={color} /><Picker value={b} onChange={(p) => setPair([a, p])} years={years} color={color} /><span className="muted cmp-d">Cambio</span></div>
        {rows.map((r) => {
          const va = sa.data ? r.get(sa.data) : null, vb = sb.data ? r.get(sb.data) : null;
          const d = r.delta && va != null && vb != null ? pctDelta(va, vb) : null;
          return (
            <div key={r.key} className={`cmp-row${r.key === emphasize ? " hl" : ""}`} style={{ ["--c" as string]: color }}>
              <span className="cmp-l">{r.label}</span>
              <span className="cmp-v mono">{sa.data ? r.fmt(va!, sa.data, paceType) : "…"}</span>
              <span className="cmp-v mono muted">{sb.data ? r.fmt(vb!, sb.data, paceType) : "…"}</span>
              <span className={`cmp-d mono ${d == null ? "" : d >= 0 ? "up" : "down"}`}>{d == null ? "—" : `${d >= 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(0)}%`}</span>
            </div>
          );
        })}
        <div className="cmp-foot muted">{label(a)} frente a {label(b)}</div>
      </div>
    </div>
  );
}
