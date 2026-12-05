import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../api";
import ActivityTable from "../components/ActivityTable";
import WeeklyChart from "../components/WeeklyChart";
import WeightChart from "../components/WeightChart";
import { hours, weekLabel } from "../format";

function delta(cur: number, prev: number, unit: string) {
  const d = cur - prev;
  return `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(unit === "km" ? 1 : 0)} ${unit} vs semana ant.`;
}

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

  return (
    <>
      <div className="page-head enter">
        <div>
          <div className="eyebrow">{cur ? `${ci === (w?.length ?? 0) - 1 ? "Esta semana" : "Última semana con datos"} · ${weekLabel(cur.week_start)}` : "Esta semana"}</div>
          <h1 className="h1">Dashboard</h1>
        </div>
      </div>

      {weekly.isError && <div className="error">No se pudo cargar la API. ¿Está corriendo <span className="mono">garmin serve</span>?</div>}

      <div className="grid kpis">
        {[
          { l: "Distancia", v: cur ? cur.km.toFixed(1) : "—", u: "km", d: cur && prev ? delta(cur.km, prev.km, "km") : "" },
          { l: "Desnivel +", v: cur ? String(cur.elevation_m) : "—", u: "m", d: cur && prev ? delta(cur.elevation_m, prev.elevation_m, "m") : "" },
          { l: "Tiempo", v: cur ? hours(cur.seconds).replace(" h", "") : "—", u: "h", d: cur && prev ? `${hours(prev.seconds)} la semana ant.` : "" },
          { l: "Sesiones", v: cur ? String(cur.sessions) : "—", u: "", d: prev ? `${prev.sessions} la semana ant.` : "" },
        ].map((k, i) => (
          <div key={k.l} className="card kpi enter" style={{ ["--i" as string]: i + 1 }}>
            <div className="label">{k.l}</div>
            <div className="value">{k.v}<small>{k.u}</small></div>
            <div className="delta">{k.d || " "}</div>
          </div>
        ))}
      </div>

      <section className="section enter" style={{ ["--i" as string]: 5 }}>
        <div className="card">
          {w ? <WeeklyChart weeks={w} highlight={ci} /> : <div className="skeleton" style={{ height: 300 }} />}
        </div>
      </section>

      <section className="section enter" style={{ ["--i" as string]: 6 }}>
        <div className="card">
          <div className="section-head">
            <h2 className="h2">Peso</h2>
            {lastKg && firstKg && (
              <span className="mono muted" style={{ fontSize: 13 }}>
                {lastKg.kg} kg · {lastKg.kg - firstKg.kg >= 0 ? "+" : "−"}{Math.abs(lastKg.kg - firstKg.kg).toFixed(1)} desde el primer registro
              </span>
            )}
          </div>
          {weight.data ? <WeightChart data={weight.data} /> : <div className="skeleton" style={{ height: 220 }} />}
        </div>
      </section>

      <section className="section enter" style={{ ["--i" as string]: 7 }}>
        <div className="section-head">
          <h2 className="h2">Últimas actividades</h2>
          <Link to="/activities" className="muted" style={{ fontSize: 14 }}>Ver todas →</Link>
        </div>
        {recent.data ? <ActivityTable items={recent.data.items} /> : <div className="skeleton" style={{ height: 300 }} />}
      </section>
    </>
  );
}
