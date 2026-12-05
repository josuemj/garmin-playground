import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type ActivityFilters, type Summary } from "../api";
import { hours, monthName, monthRange, pctDelta, speedLabel } from "../format";

type Period = { mode: "month" | "year"; y: number; m: number };
const range = (p: Period) => (p.mode === "year" ? { from: `${p.y}-01-01`, to: `${p.y}-12-31` } : monthRange(p.y, p.m));
const label = (p: Period) => (p.mode === "year" ? String(p.y) : `${monthName(p.m)} ${p.y}`);

function Picker({ value, onChange, years, color }: { value: Period; onChange: (p: Period) => void; years: number[]; color: string }) {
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

const ROWS: { key: string; label: string; get: (s: Summary) => number; fmt: (v: number, s: Summary, type?: string) => string; delta: boolean }[] = [
  { key: "seconds", label: "Tiempo", get: (s) => s.seconds, fmt: (v) => hours(v), delta: true },
  { key: "km", label: "Distancia", get: (s) => s.km, fmt: (v) => `${v.toFixed(1)} km`, delta: true },
  { key: "elevation_m", label: "Desnivel +", get: (s) => s.elevation_m, fmt: (v) => `${Math.round(v)} m`, delta: true },
  { key: "sessions", label: "Sesiones", get: (s) => s.sessions, fmt: (v) => String(v), delta: true },
  { key: "speed", label: "Ritmo / vel. media", get: (s) => s.avg_speed ?? 0, fmt: (_v, s, t) => (s.avg_speed ? speedLabel(t ?? "running", s.avg_speed) : "—"), delta: false },
];

export default function Compare({ filters, years, last, color, emphasize, paceType }: {
  filters: ActivityFilters; years: number[]; last: { y: number; m: number }; color: string; emphasize: string; paceType: string;
}) {
  const prevM = last.m === 1 ? { y: last.y - 1, m: 12 } : { y: last.y, m: last.m - 1 };
  const [a, setA] = useState<Period>({ mode: "month", ...last });
  const [b, setB] = useState<Period>({ mode: "month", ...prevM });
  const setMode = (mode: "month" | "year") => { setA({ ...a, mode }); setB(mode === "year" ? { ...b, mode, y: a.y - 1 } : { ...b, mode, ...prevM }); };
  const usePeriod = (p: Period) => useQuery({ queryKey: ["summary", "cmp", filters, p], queryFn: () => api.summary({ ...filters, date_from: range(p).from, date_to: range(p).to }) });
  const sa = usePeriod(a), sb = usePeriod(b);

  const rows = [...ROWS].sort((x, y) => (x.key === emphasize ? -1 : y.key === emphasize ? 1 : 0));
  return (
    <div className="card">
      <div className="section-head">
        <h2 className="h2">Comparar períodos</h2>
        <div className="tabs" role="group" aria-label="Tipo de período">
          <button className="tab" aria-pressed={a.mode === "month"} onClick={() => setMode("month")}>Mes</button>
          <button className="tab" aria-pressed={a.mode === "year"} onClick={() => setMode("year")}>Año</button>
        </div>
      </div>
      <div className="cmp">
        <div className="cmp-head"><span /><Picker value={a} onChange={setA} years={years} color={color} /><Picker value={b} onChange={setB} years={years} color={color} /><span className="muted cmp-d">Cambio</span></div>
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
