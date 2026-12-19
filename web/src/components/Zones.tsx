import { duration } from "../format";
import { ZONES } from "../theme";

export default function Zones({ zones, ranges }: { zones: number[]; ranges?: { min_bpm: number; max_bpm: number }[] }) {
  const max = Math.max(...zones, 1), total = zones.reduce((a, b) => a + b, 0) || 1;
  return (
    <div className="zones">
      {zones.map((z, i) => (
        <div key={i} className={`zone${ranges ? " ranged" : ""}`}>
          <span className="muted">Z{i + 1}</span>
          {ranges?.[i] && <span className="zone-range">{ranges[i].min_bpm}–{ranges[i].max_bpm}</span>}
          <div className="bar"><i style={{ width: `${(z / max) * 100}%`, background: ZONES[i], animationDelay: `${i * 45}ms` }} /></div>
          <span className="r" style={{ textAlign: "right" }}>{duration(z)} · {Math.round((z / total) * 100)}%</span>
        </div>
      ))}
    </div>
  );
}
