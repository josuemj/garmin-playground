import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { api, type Group } from "../api";
import { currentVsPrevious, hours, pctDelta, sparkFrom, type Granularity } from "../format";
import { GROUP_META } from "../typeMeta";
import Contours from "./Contours";

type Totals = { km: number; seconds: number; sessions: number; elevation_m: number };
const BIG = {
  km: { get: (m: Totals) => m.km, fmt: (v: number) => v.toFixed(1), unit: "km", label: "Distancia" },
  seconds: { get: (m: Totals) => m.seconds / 3600, fmt: (v: number) => v.toFixed(1), unit: "h", label: "Tiempo" },
  sessions: { get: (m: Totals) => m.sessions, fmt: (v: number) => String(Math.round(v)), unit: "ses.", label: "Sesiones" },
} as const;

// Tarjeta de enfoque: periodo en curso (semana por defecto) frente al anterior con los mismos días transcurridos.
export default function FocusCard({ group, g, index }: { group: Group; g: Granularity; index: number }) {
  const meta = GROUP_META[group.key] ?? GROUP_META.other;
  const big = BIG[meta.big];
  const { cur, prev, curLabel, prevLabel } = currentVsPrevious(g);
  const sCur = useQuery({ queryKey: ["summary", "card", group.key, g, "cur"], queryFn: () => api.summary({ group: group.key, date_from: cur.from, date_to: cur.to }) });
  const sPrev = useQuery({ queryKey: ["summary", "card", group.key, g, "prev"], queryFn: () => api.summary({ group: group.key, date_from: prev.from, date_to: prev.to }) });
  const bars = useQuery({ queryKey: ["series", "card", group.key, g], queryFn: () => api.series(g, { group: group.key, date_from: sparkFrom(g) }) });

  const val = sCur.data ? big.get({ ...sCur.data, elevation_m: sCur.data.elevation_m }) : null;
  const pv = sPrev.data ? big.get(sPrev.data) : null;
  const d = val != null && pv != null ? pctDelta(val, pv) : null;
  const series = bars.data ?? [];
  const maxV = Math.max(1, ...series.map((m) => big.get(m)));
  const Icon = meta.Icon;
  const c = sCur.data;

  return (
    <Link to={`/focus/${group.key}${g === "week" ? "" : `?g=${g}`}`} className={`focus-card ${group.key} enter`} style={{ ["--i" as string]: index + 1, ["--c" as string]: meta.color }}>
      {group.key === "running" && <Contours />}
      <div className="fc-top">
        <span className="fc-icon"><Icon size={20} strokeWidth={2.2} /></span>
        <span className="fc-title">{group.label}</span>
        <ArrowUpRight className="fc-go" size={20} />
      </div>
      <div className="fc-eyebrow">{curLabel} · {big.label}</div>
      <div className="fc-num">{val != null ? big.fmt(val) : "—"}<small>{big.unit}</small></div>
      <div className="fc-delta">
        {d != null ? <span className={`chip-d ${d >= 0 ? "up" : "down"}`}>{d >= 0 ? "▲" : "▼"} {Math.abs(d).toFixed(0)}%</span> : pv === 0 && val ? <span className="chip-d up">nuevo</span> : null}
        <span>{prevLabel}</span>
      </div>
      <div className="fc-spark" aria-hidden>
        {series.map((m, k) => <i key={m.start} className={k === series.length - 1 ? "on" : ""} style={{ height: `${Math.max(6, (big.get(m) / maxV) * 100)}%`, ["--k" as string]: k }} />)}
      </div>
      <div className="fc-stats">
        {meta.big !== "km" && <div><b>{c ? c.km.toFixed(0) : "—"}</b><span>km</span></div>}
        {meta.big !== "seconds" && <div><b>{c ? hours(c.seconds).replace(" h", "") : "—"}</b><span>h</span></div>}
        <div><b>{c ? c.elevation_m : "—"}</b><span>m D+</span></div>
        {meta.big !== "sessions" && <div><b>{c ? c.sessions : "—"}</b><span>ses.</span></div>}
      </div>
    </Link>
  );
}
