import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import ActivityTable from "../components/ActivityTable";
import FocusCard from "../components/FocusCard";
import GranularityTabs from "../components/Granularity";
import PeriodChart from "../components/PeriodChart";
import WeightChart from "../components/WeightChart";
import { GROUP_META } from "../typeMeta";
import { useTheme } from "../theme";
import { useGranularity } from "../useGranularity";

const sign = (d: number, digits = 0) => `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(digits)}`;
const SUB = { week: "Semana en curso", month: "Mes en curso", year: "Año en curso" };

export default function Dashboard() {
  const { C } = useTheme();
  const [g, setG] = useGranularity();
  const [gk, setGk] = useState<string>("");
  const groups = useQuery({ queryKey: ["groups"], queryFn: api.groups });
  const series = useQuery({ queryKey: ["series", "dash", g, gk], queryFn: () => api.series(g, gk ? { group: gk } : {}) });
  const weight = useQuery({ queryKey: ["weight"], queryFn: api.weight });
  const recent = useQuery({ queryKey: ["activities", "recent"], queryFn: () => api.activities({ limit: 8 }) });

  const lastKg = weight.data?.[weight.data.length - 1];
  const firstKg = weight.data?.[0];
  const gcolor = (gk && GROUP_META[gk]?.color) || C.blue;

  return (
    <>
      {series.isError && (
        <div className="error">
          <b>No se pudo cargar la API.</b> Levántala con <code>./dev.sh</code> o abre <code>http://localhost:8000</code>.
        </div>
      )}

      <div className="page-head enter">
        <div>
          <div className="eyebrow">{SUB[g]}</div>
          <h1 className="h1">Dashboard</h1>
        </div>
        <GranularityTabs value={g} onChange={setG} />
      </div>

      <div className="focus-grid">
        {groups.data ? groups.data.map((gr, i) => <FocusCard key={gr.key + g} group={gr} g={g} index={i} />)
          : [0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 380 }} />)}
      </div>

      <section className="section grid two-eq enter" style={{ ["--i" as string]: 4 }}>
        <div className="card">
          {series.data ? (
            <PeriodChart key={g + gk} data={series.data} g={g} color={gcolor}
              extra={
                <div className="tabs" role="group" aria-label="Enfoque">
                  {[["", "Todo"], ...(groups.data ?? []).map((x) => [x.key, x.label])].map(([k, l]) => (
                    <button key={k} className="tab" aria-pressed={gk === k} onClick={() => setGk(k)}>{l}</button>
                  ))}
                </div>} />
          ) : <div className="skeleton" style={{ height: 340 }} />}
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
