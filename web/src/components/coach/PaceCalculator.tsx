import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api";
import { hms, parsePace } from "../../format";
import { ZONES } from "../../theme";

const zoneColor = (z?: number) => (z && z >= 1 ? ZONES[Math.min(z, 5) - 1] : "var(--meta)");

// Calculadora con TUS datos: ritmo → zona/FC esperada, y zona → rango de ritmos (misma lógica que usará el entrenador).
export default function PaceCalculator() {
  const [txt, setTxt] = useState("5:30");
  const [terrain, setTerrain] = useState<"flat" | "uphill">("flat");
  const pace = parsePace(txt);
  const one = useQuery({ queryKey: ["p2z", pace, terrain], queryFn: () => api.paceToZone(pace!, terrain), enabled: pace != null });
  const all = useQuery({ queryKey: ["z2p", terrain], queryFn: () => Promise.all([1, 2, 3, 4, 5].map((z) => api.zoneToPace(z, terrain))) });

  return (
    <div className="card">
      <div className="section-head">
        <h2 className="h2">Ritmo ↔ zona</h2>
        <div className="tabs" role="group" aria-label="Terreno">
          <button className="tab" aria-pressed={terrain === "flat"} onClick={() => setTerrain("flat")}>Plano</button>
          <button className="tab" aria-pressed={terrain === "uphill"} onClick={() => setTerrain("uphill")}>Cuesta 5–15%</button>
        </div>
      </div>
      <div className="calc-row">
        <label htmlFor="pace" className="muted">Quiero correr a</label>
        <input id="pace" className="pace-input mono" value={txt} onChange={(e) => setTxt(e.target.value)} inputMode="numeric" placeholder="5:30" aria-invalid={pace == null} />
        <span className="muted">/km</span>
      </div>
      <div className="calc-res" aria-live="polite">
        {pace == null ? <span className="muted">Escribe un ritmo como 5:30</span>
          : one.data?.ok ? (
            <>
              <span className="zone-chip" style={{ background: zoneColor(one.data.zone), color: one.data.zone === 1 ? "#0a1230" : "#fff" }}>Z{one.data.zone || "<1"}</span>
              <span>FC esperada <b className="mono">{one.data.expected_hr} ppm</b> <span className="muted">(rango {one.data.hr_range?.join("–")})</span></span>
              <span className="muted tag-sm">confianza {one.data.confidence}</span>
              {one.data.note && <p className="calc-note">{one.data.note}</p>}
            </>
          ) : <span className="muted">{one.data?.reason ?? "Calculando…"}</span>}
      </div>
      <div className="zone-table">
        {all.data?.map((z, i) => (
          <div key={i} className="zt-row">
            <span className="zone-chip sm" style={{ background: ZONES[i], color: i === 0 ? "#0a1230" : "#fff" }}>Z{i + 1}</span>
            <span className="mono muted">{z.hr_range?.join("–")} ppm</span>
            <span className="mono">{z.ok ? `${z.pace_range?.[0]} – ${z.pace_range?.[1]} /km` : "sin datos"}</span>
          </div>
        ))}
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>Aprendido de tus muestras del último año. Las zonas son % de tu FC máx. (50-60-70-80-90).</p>
    </div>
  );
}
