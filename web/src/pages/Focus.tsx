import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, type ActivityFilters } from "../api";
import ActivityTable from "../components/ActivityTable";
import Compare from "../components/Compare";
import MonthlyChart from "../components/MonthlyChart";
import { duration, hours, speedLabel, typeLabel } from "../format";
import { GROUP_META, TypeIcon, typeMeta } from "../typeMeta";

const EMPHASIS: Record<string, "seconds" | "km" | "sessions"> = { cycling: "seconds", running: "km", other: "sessions" };

// Vista ampliada de un enfoque. Los filtros viven en la URL (se pueden compartir y volver atrás).
export default function Focus() {
  const key = useParams().group ?? "running";
  const [sp, setSp] = useSearchParams();
  const types = sp.get("type")?.split(",").filter(Boolean) ?? [];
  const year = sp.get("year") ?? "";
  const num = (k: string) => sp.get(k) ?? "";
  const set = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
    setSp(n, { replace: true });
  };
  const toggle = (t: string) => set({ type: (types.includes(t) ? types.filter((x) => x !== t) : [...types, t]).join(",") || null });

  const groups = useQuery({ queryKey: ["groups"], queryFn: api.groups });
  const health = useQuery({ queryKey: ["health", "meta"], queryFn: api.health, staleTime: 300_000 });
  const typeCounts = useQuery({ queryKey: ["types"], queryFn: api.types });
  const g = groups.data?.find((x) => x.key === key);
  const meta = GROUP_META[key] ?? GROUP_META.other;
  const Icon = meta.Icon;

  const base: ActivityFilters = { group: key, type: types, min_km: num("min_km"), max_km: num("max_km"), min_elev: num("min_elev"), max_elev: num("max_elev") };
  const dated: ActivityFilters = { ...base, ...(year ? { date_from: `${year}-01-01`, date_to: `${year}-12-31` } : {}) };
  const sum = useQuery({ queryKey: ["summary", dated], queryFn: () => api.summary(dated) });
  const monthly = useQuery({ queryKey: ["monthly", dated], queryFn: () => api.monthly(dated) });
  const list = useQuery({ queryKey: ["activities", "focus", dated], queryFn: () => api.activities({ ...dated, limit: 12 }) });

  const y0 = health.data?.first ? Number(health.data.first.slice(0, 4)) : new Date().getFullYear();
  const y1 = health.data?.last ? Number(health.data.last.slice(0, 4)) : y0;
  const years = Array.from({ length: y1 - y0 + 1 }, (_, i) => y1 - i);
  // Mes por defecto del comparador: el último mes COMPLETO (si el dato más reciente cae a inicios de mes, el anterior)
  const lastDay = health.data?.last ? Number(health.data.last.slice(8, 10)) : 31;
  let last = health.data?.last ? { y: Number(health.data.last.slice(0, 4)), m: Number(health.data.last.slice(5, 7)) } : null;
  if (last && lastDay < 25) last = last.m === 1 ? { y: last.y - 1, m: 12 } : { y: last.y, m: last.m - 1 };
  const paceType = key === "running" ? (types.length === 1 ? types[0] : "running") : types[0] ?? "cycling";
  const s = sum.data;
  const filtered = types.length || year || num("min_km") || num("max_km") || num("min_elev") || num("max_elev");
  const maxBy = Math.max(1, ...(s?.by_type.map((t) => (key === "cycling" ? t.seconds : t.km)) ?? [1]));

  const tiles: [string, string, string][] = s ? [
    ["Sesiones", String(s.sessions), ""],
    ["Distancia", s.km.toFixed(1), "km"],
    ["Desnivel +", String(s.elevation_m), "m"],
    ["Tiempo", hours(s.seconds).replace(" h", ""), "h"],
    [key === "running" ? "Ritmo medio" : "Vel. media", s.avg_speed ? speedLabel(paceType, s.avg_speed).replace(/ \/km| km\/h/, "") : "—", key === "running" ? "/km" : "km/h"],
    ["FC media", s.avg_hr ? String(Math.round(s.avg_hr)) : "—", "ppm"],
  ] : [];

  return (
    <div style={{ ["--c" as string]: meta.color }}>
      <Link to="/" className="back">← Dashboard</Link>
      <div className="focus-hero enter">
        <span className="fh-icon"><Icon size={34} strokeWidth={2} /></span>
        <div>
          <div className="eyebrow" style={{ color: "var(--c)" }}>Enfoque</div>
          <h1 className="h1">{g?.label ?? key}</h1>
          <p className="muted" style={{ marginTop: 6 }}>{meta.blurb}</p>
        </div>
        {filtered ? <button className="btn" style={{ marginLeft: "auto" }} onClick={() => setSp({}, { replace: true })}>Limpiar filtros</button> : null}
      </div>

      <div className="card filters-card enter" style={{ ["--i" as string]: 1 }}>
        <div className="field">
          <label>Tipo</label>
          <div className="chips">
            {g?.types.map((t) => {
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
        <div className="field">
          <label>Año</label>
          <div className="chips">
            <button className="chip" aria-pressed={!year} onClick={() => set({ year: null })}>Todos</button>
            {years.map((y) => <button key={y} className="chip" aria-pressed={year === String(y)} onClick={() => set({ year: String(y) })}>{y}</button>)}
          </div>
        </div>
        <div className="ranges">
          <div className="field"><label>Distancia (km)</label>
            <div className="pair"><input type="number" min={0} placeholder="mín" value={num("min_km")} onChange={(e) => set({ min_km: e.target.value })} aria-label="Distancia mínima" /><span>–</span><input type="number" min={0} placeholder="máx" value={num("max_km")} onChange={(e) => set({ max_km: e.target.value })} aria-label="Distancia máxima" /></div></div>
          <div className="field"><label>Desnivel + (m)</label>
            <div className="pair"><input type="number" min={0} placeholder="mín" value={num("min_elev")} onChange={(e) => set({ min_elev: e.target.value })} aria-label="Desnivel mínimo" /><span>–</span><input type="number" min={0} placeholder="máx" value={num("max_elev")} onChange={(e) => set({ max_elev: e.target.value })} aria-label="Desnivel máximo" /></div></div>
        </div>
      </div>

      <div className="tiles enter" style={{ ["--i" as string]: 2 }}>
        {s ? tiles.map(([l, v, u], i) => (
          <div key={l} className={`tile${i === 0 ? " hl" : ""}`}><div className="label">{l}</div><div className="value">{v}<small>{u}</small></div></div>
        )) : [0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton" style={{ height: 90 }} />)}
      </div>

      <section className="section grid two-eq enter" style={{ ["--i" as string]: 3 }}>
        <div className="card">
          {monthly.data ? <MonthlyChart key={key + year} data={monthly.data} color={meta.color} initial={key === "cycling" ? "seconds" : "km"} /> : <div className="skeleton" style={{ height: 320 }} />}
        </div>
        <div className="card">
          <div className="section-head"><h2 className="h2">Por tipo</h2></div>
          <div className="bytype">
            {s?.by_type.length ? s.by_type.map((t) => (
              <div key={t.type_key} className="bt-row">
                <TypeIcon type={t.type_key} size={34} />
                <div className="bt-main">
                  <div className="bt-top"><b>{typeLabel(t.type_key)}</b><span className="mono muted">{t.sessions} ses. · {t.km.toFixed(0)} km · {duration(t.seconds).split(":").slice(0, 2).join(":")} h</span></div>
                  <div className="bt-bar"><i style={{ width: `${((key === "cycling" ? t.seconds : t.km) / maxBy) * 100}%`, background: typeMeta(t.type_key).color }} /></div>
                </div>
              </div>
            )) : <div className="muted">Sin datos con estos filtros.</div>}
          </div>
        </div>
      </section>

      {last && (
        <section className="section enter" style={{ ["--i" as string]: 4 }}>
          <Compare key={key + types.join()} filters={base} years={years} last={last} color={meta.color} emphasize={EMPHASIS[key] ?? "km"} paceType={paceType} />
        </section>
      )}

      <section className="section enter" style={{ ["--i" as string]: 5 }}>
        <div className="section-head">
          <h2 className="h2">Actividades {list.data ? <span className="muted" style={{ fontWeight: 400 }}>· {list.data.total}</span> : null}</h2>
          <Link to={`/activities?type=${(types.length ? types : g?.types ?? []).join(",")}`} className="btn">Ver en lista →</Link>
        </div>
        {list.data ? <ActivityTable items={list.data.items} /> : <div className="skeleton" style={{ height: 300 }} />}
      </section>
    </div>
  );
}
