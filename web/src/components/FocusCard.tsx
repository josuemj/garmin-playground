import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import { api, type Group } from "../api";
import { hours, monthName, monthRange, pctDelta, ymd } from "../format";
import { GROUP_META } from "../typeMeta";
import Contours from "./Contours";

const BIG = {
  km: { get: (m: { km: number }) => m.km, fmt: (v: number) => v.toFixed(1), unit: "km", label: "Distancia" },
  seconds: { get: (m: { seconds: number }) => m.seconds / 3600, fmt: (v: number) => v.toFixed(1), unit: "h", label: "Tiempo" },
  sessions: { get: (m: { sessions: number }) => m.sessions, fmt: (v: number) => String(Math.round(v)), unit: "ses.", label: "Sesiones" },
} as const;

// Tarjeta de enfoque del dashboard: mes actual contra el anterior; todo el panel es un enlace a la vista ampliada.
export default function FocusCard({ group, index }: { group: Group; index: number }) {
  const meta = GROUP_META[group.key] ?? GROUP_META.other;
  const from = new Date(); from.setMonth(from.getMonth() - 6, 1);
  const q = useQuery({ queryKey: ["monthly", "card", group.key], queryFn: () => api.monthly({ group: group.key, date_from: ymd(from) }) });
  const months = q.data ?? [];
  const cur = months[months.length - 1];
  const big = BIG[meta.big];

  // Mes en curso frente a los MISMOS días del mes anterior (no contra el mes completo)
  const now = new Date(), day = now.getDate();
  const pm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const pRange = monthRange(pm.getFullYear(), pm.getMonth() + 1);
  const pTo = ymd(new Date(pm.getFullYear(), pm.getMonth(), Math.min(day, new Date(pm.getFullYear(), pm.getMonth() + 1, 0).getDate())));
  const sCur = useQuery({ queryKey: ["summary", "card", group.key, "cur"], queryFn: () => api.summary({ group: group.key, date_from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), date_to: ymd(now) }) });
  const sPrev = useQuery({ queryKey: ["summary", "card", group.key, "prev"], queryFn: () => api.summary({ group: group.key, date_from: pRange.from, date_to: pTo }) });
  const pick = (s?: { km: number; seconds: number; sessions: number }) => (s ? big.get({ km: s.km, seconds: s.seconds, sessions: s.sessions } as never) : null);
  const val = pick(sCur.data), pv = pick(sPrev.data);
  const d = val != null && pv != null ? pctDelta(val, pv) : null;
  const maxV = Math.max(1, ...months.map((m) => big.get(m)));
  const Icon = meta.Icon;

  return (
    <Link to={`/focus/${group.key}`} className={`focus-card ${group.key} enter`} style={{ ["--i" as string]: index + 1, ["--c" as string]: meta.color }}>
      {group.key === "running" && <Contours />}
      <div className="fc-top">
        <span className="fc-icon"><Icon size={20} strokeWidth={2.2} /></span>
        <span className="fc-title">{group.label}</span>
        <ArrowUpRight className="fc-go" size={20} />
      </div>
      <div className="fc-eyebrow">{monthName(now.getMonth() + 1)} · {big.label}</div>
      <div className="fc-num">{val != null ? big.fmt(val) : "—"}<small>{big.unit}</small></div>
      <div className="fc-delta">
        {d != null ? <span className={`chip-d ${d >= 0 ? "up" : "down"}`}>{d >= 0 ? "▲" : "▼"} {Math.abs(d).toFixed(0)}%</span> : null}
        <span>{`vs ${monthName(pm.getMonth() + 1)} (1–${day})`}</span>
      </div>
      <div className="fc-spark" aria-hidden>
        {months.map((m, k) => <i key={m.month} className={k === months.length - 1 ? "on" : ""} style={{ height: `${Math.max(6, (big.get(m) / maxV) * 100)}%`, ["--k" as string]: k }} />)}
      </div>
      <div className="fc-stats">
        {meta.big !== "km" && <div><b>{cur ? cur.km.toFixed(0) : "—"}</b><span>km</span></div>}
        {meta.big !== "seconds" && <div><b>{cur ? hours(cur.seconds).replace(" h", "") : "—"}</b><span>h</span></div>}
        <div><b>{cur ? cur.elevation_m : "—"}</b><span>m D+</span></div>
        {meta.big !== "sessions" && <div><b>{cur ? cur.sessions : "—"}</b><span>ses.</span></div>}
      </div>
    </Link>
  );
}
