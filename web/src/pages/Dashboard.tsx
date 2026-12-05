import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../api";
import ActivityTable from "../components/ActivityTable";
import Contours from "../components/Contours";
import WeeklyChart from "../components/WeeklyChart";
import WeightChart from "../components/WeightChart";
import { hours, weekLabel } from "../format";

const sign = (d: number, digits = 0) => `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(digits)}`;

export default function Dashboard() {
  const weekly = useQuery({ queryKey: ["weekly", 26], queryFn: () => api.weekly(26) });
  const weight = useQuery({ queryKey: ["weight"], queryFn: api.weight });
  const recent = useQuery({ queryKey: ["activities", "recent"], queryFn: () => api.activities({ limit: 8 }) });

  const w = weekly.data;
  // Si la semana en curso aún no tiene sesiones, se muestra la última que sí
  let ci = w ? w.length - 1 : -1;
  if (w && w[ci].sessions === 0) ci = Math.max(0, w.map((x) => x.sessions > 0).lastIndexOf(true));
  const cur = w?.[ci], prev = w?.[ci - 1];
  const lastKg = weight.data?.[weight.data.length - 1];
  const firstKg = weight.data?.[0];
  const maxKm = Math.max(1, ...(w?.map((x) => x.km) ?? [1]));

  return (
    <>
      {weekly.isError && (
        <div className="error">
          <b>No se pudo cargar la API.</b> Levanta todo con <code>./dev.sh</code>, o por separado <code>.venv/bin/garmin serve</code> y <code>cd web &amp;&amp; npm run dev</code>.
        </div>
      )}

      <section className="hero enter">
        <Contours />
        <div>
          <div className="eyebrow">
            {cur ? `${ci === (w?.length ?? 0) - 1 ? "Esta semana" : "Última semana con datos"} · ${weekLabel(cur.week_start)}` : "Esta semana"}
          </div>
          <div className="hero-num">{cur ? cur.km.toFixed(1) : "—"}<small>km</small></div>
          <div className="hero-delta">{cur && prev ? `${sign(cur.km - prev.km, 1)} km vs semana anterior` : " "}</div>
        </div>
        <div className="hero-stats">
          <div className="hero-stat"><span className="l">Desnivel +</span><span className="v">{cur ? cur.elevation_m : "—"}<small>m</small></span></div>
          <div className="hero-stat"><span className="l">Tiempo</span><span className="v">{cur ? (cur.seconds / 3600).toFixed(1) : "—"}<small>h</small></span></div>
          <div className="hero-stat"><span className="l">Sesiones</span><span className="v">{cur ? cur.sessions : "—"}</span></div>
        </div>
        {w && (
          <div className="spark" aria-hidden>
            {w.map((x, k) => <i key={x.week_start} className={k === ci ? "on" : ""} style={{ height: `${Math.max(4, (x.km / maxKm) * 100)}%`, ["--k" as string]: k }} />)}
          </div>
        )}
      </section>

      <section className="section grid two-eq enter" style={{ ["--i" as string]: 2 }}>
        <div className="card">
          {w ? <WeeklyChart weeks={w} highlight={ci} /> : <div className="skeleton" style={{ height: 300 }} />}
        </div>
        <div className="card">
          <div className="section-head">
            <h2 className="h2">Peso</h2>
            {lastKg && firstKg && <span className="mono muted" style={{ fontSize: 12 }}>{lastKg.kg} kg · {sign(lastKg.kg - firstKg.kg, 1)}</span>}
          </div>
          {weight.data ? <WeightChart data={weight.data} /> : <div className="skeleton" style={{ height: 220 }} />}
        </div>
      </section>

      <section className="section enter" style={{ ["--i" as string]: 3 }}>
        <div className="section-head">
          <h2 className="h2">Últimas actividades</h2>
          <Link to="/activities" className="btn">Ver todas →</Link>
        </div>
        {recent.data ? <ActivityTable items={recent.data.items} /> : <div className="skeleton" style={{ height: 300 }} />}
      </section>
    </>
  );
}
