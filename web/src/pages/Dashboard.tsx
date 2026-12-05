import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import ActivityTable from "../components/ActivityTable";
import FocusCard from "../components/FocusCard";
import WeeklyChart from "../components/WeeklyChart";
import WeightChart from "../components/WeightChart";
import { GROUP_META } from "../typeMeta";

const sign = (d: number, digits = 0) => `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(digits)}`;

export default function Dashboard() {
  const [gk, setGk] = useState<string>("");
  const groups = useQuery({ queryKey: ["groups"], queryFn: api.groups });
  const weekly = useQuery({ queryKey: ["weekly", 26, gk], queryFn: () => api.weekly(26, gk || undefined) });
  const weight = useQuery({ queryKey: ["weight"], queryFn: api.weight });
  const recent = useQuery({ queryKey: ["activities", "recent"], queryFn: () => api.activities({ limit: 8 }) });

  const w = weekly.data;
  let ci = w ? w.length - 1 : -1;
  if (w && w[ci].sessions === 0) ci = Math.max(0, w.map((x) => x.sessions > 0).lastIndexOf(true));
  const lastKg = weight.data?.[weight.data.length - 1];
  const firstKg = weight.data?.[0];
  const gcolor = gk ? GROUP_META[gk]?.color : "#2457ff";

  return (
    <>
      {weekly.isError && (
        <div className="error">
          <b>No se pudo cargar la API.</b> Levántala con <code>./dev.sh</code> o abre <code>http://localhost:8000</code>.
        </div>
      )}

      <div className="page-head enter">
        <div>
          <div className="eyebrow">Tus enfoques</div>
          <h1 className="h1">Dashboard</h1>
        </div>
        <span className="muted" style={{ fontSize: 13 }}>Toca un enfoque para ampliar, filtrar y comparar</span>
      </div>

      <div className="focus-grid">
        {groups.data ? groups.data.map((g, i) => <FocusCard key={g.key} group={g} index={i} />)
          : [0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 360 }} />)}
      </div>

      <section className="section grid two-eq enter" style={{ ["--i" as string]: 4 }}>
        <div className="card">
          {w ? (
            <WeeklyChart weeks={w} highlight={ci} color={gcolor ?? "#2457ff"}
              extra={
                <div className="tabs" role="group" aria-label="Enfoque">
                  {[["", "Todo"], ...(groups.data ?? []).map((g) => [g.key, g.label])].map(([k, l]) => (
                    <button key={k} className="tab" aria-pressed={gk === k} onClick={() => setGk(k)}>{l}</button>
                  ))}
                </div>} />
          ) : <div className="skeleton" style={{ height: 300 }} />}
        </div>
        <div className="card tint">
          <div className="section-head">
            <h2 className="h2">Peso</h2>
            {lastKg && firstKg && <span className="mono muted" style={{ fontSize: 12 }}>{lastKg.kg} kg · {sign(lastKg.kg - firstKg.kg, 1)}</span>}
          </div>
          {weight.data ? <WeightChart data={weight.data} /> : <div className="skeleton" style={{ height: 220 }} />}
        </div>
      </section>

      <section className="section enter" style={{ ["--i" as string]: 5 }}>
        <div className="section-head">
          <h2 className="h2">Últimas actividades</h2>
          <Link to="/activities" className="btn">Ver todas →</Link>
        </div>
        {recent.data ? <ActivityTable items={recent.data.items} /> : <div className="skeleton" style={{ height: 300 }} />}
      </section>
    </>
  );
}
