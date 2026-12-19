import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import Laps from "../components/Laps";
import RouteExplorer from "../components/RouteExplorer";
import SyncedCharts from "../components/SyncedCharts";
import Zones from "../components/Zones";
import { TypeIcon, typeMeta } from "../typeMeta";
import { dateTime, duration, km, num, speedLabel, typeLabel, usesPace } from "../format";

export default function ActivityDetail() {
  const id = Number(useParams().id);
  const [hover, setHover] = useState<number | null>(null);
  const act = useQuery({ queryKey: ["activity", id], queryFn: () => api.activity(id) });
  const hrZones = useQuery({ queryKey: ["hr-zones"], queryFn: api.hrZones, staleTime: Infinity });
  const hasSeries = act.data?.has_samples;
  const samples = useQuery({ queryKey: ["samples", id], queryFn: () => api.samples(id, 2000), enabled: !!hasSeries });

  if (act.isError) return <div className="error">No se encontró la actividad. <Link to="/activities" className="muted">Volver</Link></div>;
  if (!act.data) return <div className="skeleton" style={{ height: 400 }} />;
  const a = act.data;
  const run = usesPace(a.type_key);
  const stats: [string, string, string][] = [
    ["Distancia", a.distance_m ? km(a.distance_m, 2) : "—", "km"],
    ["Tiempo", duration(a.duration_s), ""],
    [run ? "Ritmo medio" : "Velocidad media", a.distance_m ? speedLabel(a.type_key, a.avg_speed).replace(/ \/km| km\/h/, "") : "—", run ? "/km" : "km/h"],
    ["Desnivel +", a.elevation_gain_m != null ? num(a.elevation_gain_m) : "—", "m"],
    ["FC media", num(a.avg_hr), "ppm"],
    ["FC máx.", num(a.max_hr), "ppm"],
    ["Calorías", num(a.calories), "kcal"],
    ["Efecto aeróbico", num(a.aerobic_te, 1), ""],
  ];
  if (a.avg_cadence) stats.push(["Cadencia", num(a.avg_cadence), "ppm"]);
  if (a.avg_power) stats.push(["Potencia", num(a.avg_power), "W"]);
  if (a.total_sets) stats.push(["Series / reps", `${a.total_sets} / ${a.total_reps ?? "—"}`, ""]);

  const s = samples.data;
  return (
    <>
      <Link to="/activities" className="back">← Actividades</Link>
      <div className={`act-top enter${a.hr_zones_s ? "" : " solo"}`}>
        <div className="act-main">
          <div className="page-head">
            <div>
              <div className="eyebrow">{dateTime(a.start_time)}{a.location_name ? ` · ${a.location_name}` : ""}</div>
              <h1 className="h1">{a.name || "Sin título"}</h1>
            </div>
            <span className="tag-big" style={{ color: typeMeta(a.type_key).color }}><TypeIcon type={a.type_key} size={32} />{typeLabel(a.type_key)}</span>
          </div>
          <div className="stats">
            {stats.map(([l, v, u], n) => (
              <div key={l} className={n === 0 ? "stat hl" : "stat"} style={n === stats.length - 1 && stats.length % 4 ? { gridColumn: `span ${4 - (stats.length % 4) + 1}` } : undefined}><div className="label">{l}</div><div className="value">{v}<small>{u}</small></div></div>
            ))}
          </div>
        </div>
        {a.hr_zones_s && (
          <aside className="act-zones card">
            <h2 className="h2">Zonas de FC</h2>
            <Zones zones={a.hr_zones_s} ranges={hrZones.data?.zones} />
          </aside>
        )}
      </div>

      {a.has_samples && (
        <section className="section enter" style={{ ["--i" as string]: 2 }}>
          <div className="section-head"><h2 className="h2">Series</h2></div>
          {s ? <SyncedCharts samples={s} typeKey={a.type_key} onHover={setHover} /> : <div className="skeleton" style={{ height: 360 }} />}
        </section>
      )}

      {a.has_gps && s?.lat && s.lon && (
        <section className="section enter" style={{ ["--i" as string]: 3 }}>
          <div className="section-head"><h2 className="h2">Ruta</h2><span className="mono muted" style={{ fontSize: 12 }}>2D · 3D · recorrido</span></div>
          <RouteExplorer samples={s} typeKey={a.type_key} startTime={a.start_time} hover={hover} />
        </section>
      )}

      {a.laps.length > 0 && (
        <section className="enter" style={{ ["--i" as string]: 4, marginTop: "48px", minWidth: 0 }}>
          <div className="section-head"><h2 className="h2">Laps</h2><span className="mono muted" style={{ fontSize: 13 }}>{a.laps.length}</span></div>
          <Laps laps={a.laps} typeKey={a.type_key} />
        </section>
      )}

      {!a.has_samples && <div className="empty" style={{ marginTop: "48px" }}>Sin archivo FIT utilizable: solo hay resumen para esta actividad.</div>}
    </>
  );
}
