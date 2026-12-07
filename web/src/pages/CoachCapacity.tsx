import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, type Snapshot } from "../api";
import CoachTabs from "../components/coach/CoachTabs";
import PaceCalculator from "../components/coach/PaceCalculator";
import RacePredictor from "../components/coach/RacePredictor";
import PeriodChart from "../components/PeriodChart";
import { useChartTheme } from "../components/Tooltip";
import { dateShort, hms, paceSec } from "../format";
import { ZONES } from "../theme";
import { typeLabel } from "../format";

const EX_ES: Record<string, string> = { bench_press: "Press banca", deadlift: "Peso muerto", curl: "Curl", triceps_extension: "Tríceps", lateral_raise: "Elev. laterales", squat: "Sentadilla", sit_up: "Abdominales", row: "Remo" };
const DIST: Record<string, string> = { "1000": "1 km", "1609": "1 milla", "5000": "5K", "10000": "10K", "21098": "Media", "42195": "Maratón" };

function Tile({ label, value, unit, hint, hl }: { label: string; value: string; unit?: string; hint?: string; hl?: boolean }) {
  return <div className={`tile${hl ? " hl" : ""}`}><div className="label">{label}</div><div className="value">{value}<small>{unit}</small></div><div className="tile-d">{hint ?? " "}</div></div>;
}

function HrCard({ s }: { s: Snapshot }) {
  const qc = useQueryClient();
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const [max, setMax] = useState("");
  useEffect(() => { setMax(profile.data?.max_hr ? String(profile.data.max_hr) : ""); }, [profile.data?.max_hr]);
  const save = async (v: string) => {
    const n = v === "" ? null : Number(v);
    if (n !== null && (n < 120 || n > 230)) return;
    await api.saveProfile({ ...profile.data, max_hr: n });
    qc.invalidateQueries({ queryKey: ["profile"] }); qc.invalidateQueries({ queryKey: ["snapshot"] }); qc.invalidateQueries({ queryKey: ["p2z"] }); qc.invalidateQueries({ queryKey: ["z2p"] });
  };
  const h = s.hr;
  return (
    <div className="card">
      <div className="section-head"><h2 className="h2">Frecuencia cardíaca</h2><span className="mono muted" style={{ fontSize: 12 }}>máx. usada {h.max_hr_used} · {h.max_hr_source}</span></div>
      <div className="zones">
        {h.zones.map((z, i) => (
          <div key={z.zone} className="zone" style={{ gridTemplateColumns: "28px 1fr 96px" }}>
            <span className="muted">Z{z.zone}</span>
            <div className="bar"><i style={{ width: `${Math.max(2, h.zone_time_pct_12w[i] * 2)}%`, background: ZONES[i] }} /></div>
            <span className="mono" style={{ textAlign: "right" }}>{h.zone_time_pct_12w[i]}% <span className="muted">{z.min_bpm}–{z.max_bpm}</span></span>
          </div>
        ))}
      </div>
      <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>Últimas 12 semanas: <b>{h.easy_pct}%</b> fácil (Z1-2) · {h.moderate_pct}% Z3 · {h.hard_pct}% fuerte (Z4-5). Referencia 80/20 → ≥ 80% fácil.</p>
      <div className="calc-row" style={{ marginTop: 14 }}>
        <label htmlFor="maxhr" className="muted">FC máx. real</label>
        <input id="maxhr" type="number" min={120} max={230} value={max} placeholder={String(h.max_hr_p95 ?? "")} onChange={(e) => setMax(e.target.value)} onBlur={(e) => save(e.target.value)} className="pace-input mono" />
        <span className="muted" style={{ fontSize: 12 }}>vacío = usar p99 observado ({h.max_hr_observed} máx.)</span>
      </div>
    </div>
  );
}

function EfficiencyCard({ s }: { s: Snapshot }) {
  const { C, axis, axisLine, gridStroke, tipStyle } = useChartTheme();
  const e = s.efficiency;
  const data = e.months.map((m) => ({ month: m.month.slice(2), pace: m.pace_s_km }));
  const t = e.trend_s_km_last3_vs_first3;
  return (
    <div className="card">
      <div className="section-head"><h2 className="h2">Eficiencia aeróbica</h2><span className="mono muted" style={{ fontSize: 12 }}>ritmo a {e.band_bpm[0]}–{e.band_bpm[1]} ppm, plano</span></div>
      {data.length >= 3 ? (
        <>
          <div style={{ height: 180 }}>
            <ResponsiveContainer>
              <LineChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <CartesianGrid stroke={gridStroke} vertical={false} />
                <XAxis dataKey="month" {...axis} axisLine={axisLine} />
                <YAxis {...axis} axisLine={false} width={44} reversed domain={["dataMin - 10", "dataMax + 10"]} tickFormatter={(v) => paceSec(Number(v))} />
                <Tooltip {...tipStyle} formatter={(v) => [`${paceSec(Number(v))} /km`, "Ritmo"]} />
                <Line type="monotone" dataKey="pace" stroke={C.blue} strokeWidth={2.25} dot={{ r: 3, fill: C.blue, strokeWidth: 0 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="muted" style={{ fontSize: 13, marginTop: 8 }}>
            {t == null ? null : t > 5 ? <>Tu ritmo a la misma FC <b>empeoró {t} s/km</b> (últimos 3 meses vs primeros 3): perdiste base aeróbica, coherente con menos volumen.</>
              : t < -5 ? <>Tu ritmo a la misma FC <b>mejoró {Math.abs(t)} s/km</b>: más eficiencia aeróbica.</> : <>Sin cambio claro en la eficiencia.</>}
            {" "}Más abajo = más rápido a igual esfuerzo.
          </p>
        </>
      ) : <div className="muted">Aún no hay suficientes datos planos en esa banda de FC.</div>}
    </div>
  );
}

export default function CoachCapacity() {
  const q = useQuery({ queryKey: ["snapshot"], queryFn: api.snapshot });
  const s = q.data;
  const preds = s?.predictions_flat ?? {};

  return (
    <>
      <CoachTabs />
      <div className="page-head enter">
        <div><div className="eyebrow">Coach · tu capacidad</div><h1 className="h1">Cómo estás hoy</h1></div>
        {s && <span className="muted" style={{ fontSize: 13 }}>Último dato: {s.freshness.last_activity ? dateShort(s.freshness.last_activity) : "—"}{s.freshness.days_since_last && s.freshness.days_since_last > 3 ? ` · hace ${s.freshness.days_since_last} días, sincroniza` : ""}</span>}
      </div>
      {q.isError && <div className="error"><b>No se pudo cargar tu capacidad.</b> Revisa que la API esté corriendo.</div>}

      {!s ? <div className="skeleton" style={{ height: 420 }} /> : (
        <>
          <div className="tiles enter" style={{ ["--i" as string]: 1 }}>
            <Tile hl label="Km/sem (4 sem)" value={s.volume.avg_km_4w.toFixed(1)} unit="km" hint={s.volume.ramp_pct_4w_vs_prev4 != null ? `${s.volume.ramp_pct_4w_vs_prev4 >= 0 ? "▲" : "▼"} ${Math.abs(s.volume.ramp_pct_4w_vs_prev4)}% vs 4 previas` : undefined} />
            <Tile label="Promedio 26 sem" value={s.volume.avg_km_26w.toFixed(1)} unit="km" hint={`pico ${s.volume.peak_week_km_26w.toFixed(0)} km`} />
            <Tile label="Desnivel/sem" value={String(Math.round(s.volume.avg_elev_4w))} unit="m" hint="últimas 4 sem" />
            <Tile label="Sesiones/sem" value={s.consistency.sessions_per_week_8w.toFixed(1)} hint={`hueco máx. ${s.consistency.longest_gap_days_12w} d`} />
            <Tile label="Gym/sem" value={s.gym.sessions_per_week_12w.toFixed(1)} hint={`${s.gym.sessions_12w} en 12 sem`} />
            <Tile label="Peso" value={s.weight.latest_kg?.toFixed(1) ?? "—"} unit="kg" hint={s.weight.change_30d != null ? `${s.weight.change_30d >= 0 ? "+" : "−"}${Math.abs(s.weight.change_30d)} en 30 d` : undefined} />
          </div>

          <section className="section grid two-eq enter" style={{ ["--i" as string]: 2 }}>
            <div className="card"><PeriodChart data={s.volume.weeks} g="week" color="#4d7cff" /></div>
            <HrCard s={s} />
          </section>

          <section className="section grid two-eq enter" style={{ ["--i" as string]: 3 }}>
            <div className="card">
              <div className="section-head"><h2 className="h2">Mejores marcas y predicción</h2></div>
              <table>
                <thead><tr><th>Distancia</th><th className="r">Mejor</th><th className="r">Ritmo</th><th className="r">Predicción hoy</th></tr></thead>
                <tbody>
                  {Object.entries(s.best_efforts).map(([d, e]) => (
                    <tr key={d}><td>{DIST[d] ?? d}</td><td className="r mono">{hms(e.seconds)}</td><td className="r mono">{e.pace}</td>
                      <td className="r mono">{preds[d] ? hms(preds[d].seconds) : "—"}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>Mejores marcas de tu reloj (splits). La predicción es Riegel desde ellas, <b>sin</b> ajustar por tu forma actual.</p>
              <div className="records">
                {s.records.longest_run && <div><span className="muted">Carrera más larga</span><b className="mono">{s.records.longest_run.km} km</b></div>}
                {s.records.longest_trail && <div><span className="muted">Trail más largo</span><b className="mono">{s.records.longest_trail.km} km · +{s.records.longest_trail.elevation_m} m</b></div>}
                {s.records.max_weekly_elevation && <div><span className="muted">Semana con más D+</span><b className="mono">+{s.records.max_weekly_elevation.elevation_m} m</b></div>}
              </div>
            </div>
            <EfficiencyCard s={s} />
          </section>

          <section className="section grid two-eq enter" style={{ ["--i" as string]: 4 }}>
            <div className="grid" style={{ gap: 16 }}><PaceCalculator /><RacePredictor /></div>
            <div className="card">
              <div className="section-head"><h2 className="h2">Gym</h2><span className="mono muted" style={{ fontSize: 12 }}>12 semanas</span></div>
              <div className="bytype">
                {s.gym.top_exercises_12w.map((e) => {
                  const max = Math.max(...s.gym.top_exercises_12w.map((x) => x.reps));
                  return (
                    <div key={e.exercise} className="bt-row">
                      <div className="bt-main">
                        <div className="bt-top"><b>{EX_ES[e.exercise] ?? typeLabel(e.exercise)}</b><span className="mono muted">{e.sets} series · {e.reps} reps{e.max_weight_kg ? ` · ${e.max_weight_kg} kg` : ""}</span></div>
                        <div className="bt-bar"><i style={{ width: `${(e.reps / max) * 100}%`, background: "#e11d48" }} /></div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="muted" style={{ fontSize: 13, marginTop: 14 }}>
                {s.gym.sets_with_weight_pct === 0 ? <>Tu reloj guarda ejercicio y repeticiones, <b>pero no el peso</b>. Tus cargas de trabajo se las dirás al entrenador.</> : <>{s.gym.sets_with_weight_pct}% de las series traen peso.</>}
                {s.gym.last_session && <> Última sesión: {dateShort(s.gym.last_session)}.</>}
              </p>
            </div>
          </section>
        </>
      )}
    </>
  );
}
