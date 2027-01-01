import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, type ActivityFilters } from "../api";
import ActivityTable from "../components/ActivityTable";
import Compare from "../components/Compare";
import GranularityTabs from "../components/Granularity";
import PeriodChart from "../components/PeriodChart";
import { currentVsPrevious, duration, hours, pctDelta, periodWindow, speedLabel, typeLabel, ymd } from "../format";
import { GROUP_META, TypeIcon, typeMeta } from "../typeMeta";
import { useGranularity } from "../useGranularity";

const EMPHASIS: Record<string, "seconds" | "km" | "sessions"> = { cycling: "seconds", running: "km", walking: "seconds", other: "sessions" };

// Vista ampliada de un enfoque. Los filtros viven en la URL (se pueden compartir y volver atrás).
export default function Focus() {
  const key = useParams().group ?? "running";
  const [g, setG] = useGranularity();
  const [sp, setSp] = useSearchParams();
  const types = sp.get("type")?.split(",").filter(Boolean) ?? [];
  const set = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
    setSp(n, { replace: true });
  };
  const toggle = (t: string) => set({ type: (types.includes(t) ? types.filter((x) => x !== t) : [...types, t]).join(",") || null });

  const groups = useQuery({ queryKey: ["groups"], queryFn: api.groups });
  const health = useQuery({ queryKey: ["health", "meta"], queryFn: api.health, staleTime: 300_000 });
  const typeCounts = useQuery({ queryKey: ["types"], queryFn: api.types });
  const grp = groups.data?.find((x) => x.key === key);
  const meta = GROUP_META[key] ?? GROUP_META.other;
  const Icon = meta.Icon;

  const base: ActivityFilters = { group: key, type: types };
  // Periodo elegido con un clic en el gráfico (por defecto, el en curso): las tarjetas, "Por tipo" y la lista hablan de ese periodo.
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => setSel(null), [g, key]);
  const per = periodWindow(g, sel ?? currentVsPrevious(g).cur.from);
  // El gráfico en semanas muestra las últimas 26; en mes y año, todo el histórico
  const now = new Date(), mon26 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) - 25 * 7);
  const scope: ActivityFilters = { ...base, ...(g === "week" ? { date_from: ymd(mon26) } : {}) };
  const series = useQuery({ queryKey: ["series", g, scope], queryFn: () => api.series(g, scope) });
  const pCur = useQuery({ queryKey: ["summary", "per", g, base, per.cur], queryFn: () => api.summary({ ...base, date_from: per.cur.from, date_to: per.cur.to }) });
  const pPrev = useQuery({ queryKey: ["summary", "per", g, base, per.prev], queryFn: () => api.summary({ ...base, date_from: per.prev.from, date_to: per.prev.to }) });
  const list = useQuery({ queryKey: ["activities", "focus", base, per.cur], queryFn: () => api.activities({ ...base, date_from: per.cur.from, date_to: per.cur.to, limit: 12 }) });

  const y0 = health.data?.first ? Number(health.data.first.slice(0, 4)) : new Date().getFullYear();
  const y1 = health.data?.last ? Number(health.data.last.slice(0, 4)) : y0;
  const years = Array.from({ length: y1 - y0 + 1 }, (_, i) => y1 - i);
  // Mes por defecto del comparador: el último mes COMPLETO (si el dato más reciente cae a inicios de mes, el anterior)
  const lastDay = health.data?.last ? Number(health.data.last.slice(8, 10)) : 31;
  let last = health.data?.last ? { y: Number(health.data.last.slice(0, 4)), m: Number(health.data.last.slice(5, 7)) } : null;
  if (last && lastDay < 25) last = last.m === 1 ? { y: last.y - 1, m: 12 } : { y: last.y, m: last.m - 1 };
  const paceType = key === "running" ? (types.length === 1 ? types[0] : "running") : types[0] ?? "cycling";
  const pc = pCur.data, pp = pPrev.data;
  const s = pc; // "Por tipo" sale del mismo resumen del periodo elegido
  const filtered = types.length;
  const maxBy = Math.max(1, ...(s?.by_type.map((t) => (key === "cycling" ? t.seconds : t.km)) ?? [1]));

  const tiles: { l: string; v: string; u: string; d: number | null }[] = pc && pp ? [
    { l: "Sesiones", v: String(pc.sessions), u: "", d: pctDelta(pc.sessions, pp.sessions) },
    { l: "Distancia", v: pc.km.toFixed(1), u: "km", d: pctDelta(pc.km, pp.km) },
    { l: "Desnivel +", v: String(pc.elevation_m), u: "m", d: pctDelta(pc.elevation_m, pp.elevation_m) },
    { l: "Tiempo", v: hours(pc.seconds).replace(" h", ""), u: "h", d: pctDelta(pc.seconds, pp.seconds) },
    { l: key === "running" ? "Ritmo medio" : "Vel. media", v: pc.avg_speed ? speedLabel(paceType, pc.avg_speed).replace(/ \/km| km\/h/, "") : "—", u: key === "running" ? "/km" : "km/h", d: null },
    { l: "FC media", v: pc.avg_hr ? String(Math.round(pc.avg_hr)) : "—", u: "ppm", d: null },
  ] : [];

  return (
    <div className="focus-accent" style={{ ["--c" as string]: meta.color }}>
      <Link to="/" className="back">← Dashboard</Link>
      <div className="focus-hero enter">
        <span className="fh-icon"><Icon size={34} strokeWidth={2} /></span>
        <div>
          <div className="eyebrow" style={{ color: "var(--c)" }}>Enfoque</div>
          <h1 className="h1">{grp?.label ?? key}</h1>
          <p className="muted" style={{ marginTop: 6 }}>{meta.blurb}</p>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <GranularityTabs value={g} onChange={setG} />
          {filtered ? <button className="btn" onClick={() => { const n = new URLSearchParams(); if (g !== "week") n.set("g", g); setSp(n, { replace: true }); }}>Limpiar filtros</button> : null}
        </div>
      </div>

      <div className="card filters-card enter" style={{ ["--i" as string]: 1 }}>
        <div className="field">
          <label>Tipo</label>
          <div className="chips">
            {grp?.types.map((t) => {
              const c = typeCounts.data?.find((x) => x.type_key === t)?.count ?? 0;
              if (!c) return null;
              return (
                <button key={t} className="chip typed" aria-pressed={types.includes(t)} onClick={() => toggle(t)} style={{ ["--tc" as string]: typeMeta(t).color }}>
                  <TypeIcon type={t} size={22} />{typeLabel(t)}<span className="n">{c}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="tiles-head enter" style={{ ["--i" as string]: 2 }}><b>{per.curLabel}</b><span className="muted">{per.prevLabel}</span></div>
      <div className="tiles enter" style={{ ["--i" as string]: 2 }}>
        {tiles.length ? tiles.map((t, i) => (
          <div key={t.l} className={`tile${i === 0 ? " hl" : ""}`}>
            <div className="label">{t.l}</div>
            <div className="value">{t.v}<small>{t.u}</small></div>
            <div className={`tile-d ${t.d == null ? "" : t.d >= 0 ? "up" : "down"}`}>{t.d == null ? "\u00a0" : `${t.d >= 0 ? "▲" : "▼"} ${Math.abs(t.d).toFixed(0)}%`}</div>
          </div>
        )) : [0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton" style={{ height: 90 }} />)}
      </div>

      <section className="section grid two-eq enter" style={{ ["--i" as string]: 3 }}>
        <div className="card">
          {series.data ? <PeriodChart key={key + g} data={series.data} g={g} color={meta.color} initial={key === "cycling" ? "seconds" : "km"} selected={per.cur.from} onSelect={setSel} /> : <div className="skeleton" style={{ height: 320 }} />}
        </div>
        <div className="card">
          <div className="section-head"><h2 className="h2">Por tipo <span className="muted" style={{ fontWeight: 400, fontSize: 13 }}>· {per.curLabel}</span></h2></div>
          <div className="bytype">
            {s?.by_type.length ? s.by_type.map((t) => (
              <div key={t.type_key} className="bt-row">
                <TypeIcon type={t.type_key} size={34} />
                <div className="bt-main">
                  <div className="bt-top"><b>{typeLabel(t.type_key)}</b><span className="mono muted">{t.sessions} ses. · {t.km.toFixed(0)} km · {duration(t.seconds).split(":").slice(0, 2).join(":")} h</span></div>
                  <div className="bt-bar"><i style={{ width: `${((key === "cycling" ? t.seconds : t.km) / maxBy) * 100}%`, background: typeMeta(t.type_key).color }} /></div>
                </div>
              </div>
            )) : <div className="muted">Sin actividades en este periodo.</div>}
          </div>
        </div>
      </section>

      {last && (
        <section className="section enter" style={{ ["--i" as string]: 4 }}>
          <Compare key={key + types.join() + g} g={g} filters={base} years={years} last={last} color={meta.color} emphasize={EMPHASIS[key] ?? "km"} paceType={paceType} />
        </section>
      )}

      <section className="section enter" style={{ ["--i" as string]: 5 }}>
        <div className="section-head">
          <h2 className="h2">Actividades {list.data ? <span className="muted" style={{ fontWeight: 400 }}>· {list.data.total}</span> : null}</h2>
          <Link to={`/activities?type=${(types.length ? types : grp?.types ?? []).join(",")}&from=${per.cur.from}&to=${per.cur.to}`} className="btn">Ver en lista →</Link>
        </div>
        {list.data ? <ActivityTable items={list.data.items} /> : <div className="skeleton" style={{ height: 300 }} />}
      </section>
    </div>
  );
}
