import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import ActivityTable from "../components/ActivityTable";
import { typeLabel } from "../format";

const LIMIT = 25;

// Los filtros viven en la URL: se pueden compartir y el botón atrás funciona
export default function Activities() {
  const [sp, setSp] = useSearchParams();
  const types = sp.get("type")?.split(",").filter(Boolean) ?? [];
  const date_from = sp.get("from") ?? "", date_to = sp.get("to") ?? "", min_km = sp.get("min_km") ?? "";
  const offset = Number(sp.get("offset") ?? 0);

  const set = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
    if (!("offset" in patch)) n.delete("offset");
    setSp(n, { replace: true });
  };
  const toggle = (t: string) => set({ type: (types.includes(t) ? types.filter((x) => x !== t) : [...types, t]).join(",") || null });

  const typesQ = useQuery({ queryKey: ["types"], queryFn: api.types });
  const q = useQuery({
    queryKey: ["activities", { types, date_from, date_to, min_km, offset }],
    queryFn: () => api.activities({ type: types, date_from, date_to, min_km, limit: LIMIT, offset }),
    placeholderData: (p) => p,
  });
  const total = q.data?.total ?? 0;
  const filtered = types.length || date_from || date_to || min_km;

  return (
    <>
      <div className="page-head enter">
        <div>
          <div className="eyebrow">{q.data ? `${total} resultados` : "Cargando"}</div>
          <h1 className="h1">Actividades</h1>
        </div>
        {filtered ? <button className="btn" onClick={() => setSp({}, { replace: true })}>Limpiar filtros</button> : null}
      </div>

      <div className="filters enter" style={{ ["--i" as string]: 1 }}>
        <div className="field chips-field">
          <label>Tipo</label>
          <div className="chips">
            {typesQ.data?.map((t) => (
              <button key={t.type_key} className="chip" aria-pressed={types.includes(t.type_key)} onClick={() => toggle(t.type_key)}>
                {typeLabel(t.type_key)}<span className="n">{t.count}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="field"><label htmlFor="from">Desde</label><input id="from" type="date" value={date_from} onChange={(e) => set({ from: e.target.value })} /></div>
        <div className="field"><label htmlFor="to">Hasta</label><input id="to" type="date" value={date_to} onChange={(e) => set({ to: e.target.value })} /></div>
        <div className="field"><label htmlFor="mk">Mín. km</label><input id="mk" type="number" min={0} step={1} value={min_km} onChange={(e) => set({ min_km: e.target.value })} /></div>
      </div>

      {q.isError && <div className="error">No se pudo cargar la API.</div>}
      <div className="enter" style={{ ["--i" as string]: 2, opacity: q.isFetching && q.isPlaceholderData ? 0.6 : 1, transition: "opacity 150ms ease" }}>
        {q.data ? <ActivityTable items={q.data.items} /> : <div className="skeleton" style={{ height: 400 }} />}
      </div>

      {total > LIMIT && (
        <div className="pager">
          <button className="btn" disabled={offset === 0} onClick={() => set({ offset: String(Math.max(0, offset - LIMIT)) })}>← Anterior</button>
          <span className="mono muted" style={{ fontSize: 13 }}>{offset + 1}–{Math.min(offset + LIMIT, total)} de {total}</span>
          <button className="btn" disabled={offset + LIMIT >= total} onClick={() => set({ offset: String(offset + LIMIT) })}>Siguiente →</button>
        </div>
      )}
    </>
  );
}
