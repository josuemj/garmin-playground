import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api";
import { hms } from "../../format";

const PRESETS: [string, number, number][] = [["10K", 10, 0], ["Media", 21.1, 0], ["Maratón", 42.2, 0], ["Trail 50K · 2,500 D+", 50, 2500]];

export default function RacePredictor() {
  const [km, setKm] = useState(50), [elev, setElev] = useState(2500);
  const q = useQuery({ queryKey: ["predict", km, elev], queryFn: () => api.predict(km, elev), enabled: km > 0, retry: false });
  const p = q.data;
  return (
    <div className="card">
      <div className="section-head"><h2 className="h2">Predictor de carrera</h2></div>
      <div className="chips" style={{ marginBottom: 14 }}>
        {PRESETS.map(([l, d, e]) => <button key={l} className="chip" aria-pressed={km === d && elev === e} onClick={() => { setKm(d); setElev(e); }}>{l}</button>)}
      </div>
      <div className="pair" style={{ marginBottom: 14 }}>
        <input type="number" min={1} value={km} onChange={(e) => setKm(Number(e.target.value))} aria-label="Distancia en km" /><span>km</span>
        <input type="number" min={0} step={100} value={elev} onChange={(e) => setElev(Number(e.target.value))} aria-label="Desnivel positivo en metros" /><span>m D+</span>
      </div>
      {p?.ok ? (
        <>
          <div className="pred-main"><b className="mono">{hms(p.seconds)}</b><span className="muted"> h · rango {hms(p.range_s[0])} – {hms(p.range_s[1])}</span></div>
          <ul className="pred-list">{p.estimates.map((e) => <li key={e.method}><span className="mono">{hms(e.seconds)}</span> <span className="muted">{e.method}</span></li>)}</ul>
          <p className="muted" style={{ fontSize: 12 }}>Confianza {p.confidence}. {p.note}.</p>
        </>
      ) : <span className="muted">{q.isError ? "Sin datos suficientes para estimar." : "Calculando…"}</span>}
    </div>
  );
}
