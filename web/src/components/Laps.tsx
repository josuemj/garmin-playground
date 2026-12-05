import type { Lap } from "../api";
import { duration, km, num, speedLabel } from "../format";
import { mix, PAL_ZONES, range } from "./route";

export default function Laps({ laps, typeKey }: { laps: Lap[]; typeKey: string }) {
  if (!laps.length) return null;
  const power = laps.some((l) => l.avg_power != null);
  const [sLo, sHi] = range(laps.map((l) => l.avg_speed)), [hLo, hHi] = range(laps.map((l) => l.avg_hr));
  const dot = (v: number | null, lo: number, hi: number) =>
    v == null ? null : <i className="dot" style={{ background: mix(PAL_ZONES, (v - lo) / (hi - lo || 1)) }} />;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>#</th><th className="r">Dist.</th><th className="r">Tiempo</th><th className="r">Ritmo / vel.</th>
            <th className="r">FC med.</th><th className="r">FC máx.</th><th className="r">Cad.</th>
            {power && <th className="r">Pot.</th>}<th className="r">Desnivel</th>
          </tr>
        </thead>
        <tbody>
          {laps.map((l) => (
            <tr key={l.id}>
              <td className="mono">{l.idx + 1}</td>
              <td className="r mono">{km(l.distance_m, 2)} km</td>
              <td className="r mono">{duration(l.duration_s)}</td>
              <td className="r mono">{dot(l.avg_speed, sLo, sHi)}{speedLabel(typeKey, l.avg_speed)}</td>
              <td className="r mono">{dot(l.avg_hr, hLo, hHi)}{num(l.avg_hr)}</td>
              <td className="r mono">{num(l.max_hr)}</td>
              <td className="r mono">{num(l.avg_cadence)}</td>
              {power && <td className="r mono">{num(l.avg_power)}</td>}
              <td className="r mono">{l.ascent_m != null ? `+${num(l.ascent_m)} / −${num(l.descent_m)} m` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
