import { useNavigate } from "react-router-dom";
import type { Activity } from "../api";
import { dateShort, duration, km, num, speedLabel, typeLabel } from "../format";
import { TypeIcon, typeMeta } from "../typeMeta";

export default function ActivityTable({ items }: { items: Activity[] }) {
  const nav = useNavigate();
  if (!items.length) return <div className="empty">Sin resultados. Prueba otra palabra o limpia los filtros.</div>;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Actividad</th><th className="r">Dist.</th><th className="r">Tiempo</th>
            <th className="r">Ritmo / vel.</th><th className="r">Desnivel</th><th className="r">FC</th>
          </tr>
        </thead>
        <tbody>
          {items.map((a) => (
            <tr key={a.id} className="link" onClick={() => nav(`/activities/${a.id}`)}>
              <td className="name-cell">
                <div className="name-row">
                  <TypeIcon type={a.type_key} size={36} />
                  <div>
                    <a href={`/activities/${a.id}`} onClick={(e) => e.preventDefault()}>{a.name || "Sin título"}</a>
                    <div className="sub"><span style={{ color: typeMeta(a.type_key).color, fontWeight: 500 }}>{typeLabel(a.type_key)}</span> · {dateShort(a.start_time)}</div>
                  </div>
                </div>
              </td>
              <td className="r mono">{a.distance_m ? `${km(a.distance_m, 2)} km` : "—"}</td>
              <td className="r mono">{duration(a.duration_s)}</td>
              <td className="r mono">{a.distance_m ? speedLabel(a.type_key, a.avg_speed) : "—"}</td>
              <td className="r mono">{a.elevation_gain_m != null ? `${num(a.elevation_gain_m)} m` : "—"}</td>
              <td className="r mono">{num(a.avg_hr)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
