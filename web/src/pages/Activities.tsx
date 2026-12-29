import { useQuery } from "@tanstack/react-query";
import { ChevronDown, LayoutGrid } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { api } from "../api";
import ActivityTable from "../components/ActivityTable";
import { typeLabel } from "../format";
import { GROUP_META, TypeIcon, typeMeta } from "../typeMeta";

const LIMIT = 25;

// Los filtros viven en la URL: se pueden compartir y el botón atrás funciona
export default function Activities() {
  const [sp, setSp] = useSearchParams();
  const types = sp.get("type")?.split(",").filter(Boolean) ?? [];
  const group = sp.get("group") ?? "";
  const date_from = sp.get("from") ?? "", date_to = sp.get("to") ?? "", min_km = sp.get("min_km") ?? "";
  const offset = Number(sp.get("offset") ?? 0);
  const urlQ = sp.get("q") ?? "";
  const activeCount = (date_from ? 1 : 0) + (date_to ? 1 : 0) + (min_km ? 1 : 0);
  const [open, setOpen] = useState(activeCount > 0);
  const [text, setText] = useState(urlQ);
  const input = useRef<HTMLInputElement>(null);
  const loc = useLocation();
  useEffect(() => { if (loc.hash === "#buscar") input.current?.focus(); }, [loc.hash, loc.key]);

  const set = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
    if (!("offset" in patch)) n.delete("offset");
    setSp(n, { replace: true });
  };
  const toggle = (t: string) => set({ type: (types.includes(t) ? types.filter((x) => x !== t) : [...types, t]).join(",") || null });
  const pick = (g: string) => set({ group: g || null, type: null }); // cambiar de enfoque reinicia los tipos

  // búsqueda con debounce: escribir actualiza la URL 250 ms después de la última tecla
  useEffect(() => {
    if (text === urlQ) return;
    const t = setTimeout(() => set({ q: text.trim() || null }), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  useEffect(() => { setText(urlQ); }, [urlQ]);

  const typesQ = useQuery({ queryKey: ["types"], queryFn: api.types });
  const groupsQ = useQuery({ queryKey: ["groups"], queryFn: api.groups });
  const groupTypes = groupsQ.data?.find((g) => g.key === group)?.types ?? [];
  const q = useQuery({
    queryKey: ["activities", { q: urlQ, group, types, date_from, date_to, min_km, offset }],
    queryFn: () => api.activities({ q: urlQ, group, type: types, date_from, date_to, min_km, limit: LIMIT, offset }),
    placeholderData: (p) => p,
  });
  const total = q.data?.total ?? 0;
  const filtered = urlQ || group || types.length || date_from || date_to || min_km;

  return (
    <>
      <div className="page-head enter">
        <div>
          <div className="eyebrow">{q.data ? `${total} ${total === 1 ? "resultado" : "resultados"}${urlQ ? ` para “${urlQ}”` : ""}` : "Cargando"}</div>
          <h1 className="h1">Actividades</h1>
        </div>
        {filtered ? <button className="btn" onClick={() => setSp({}, { replace: true })}>Limpiar filtros</button> : null}
      </div>

      <div className="searchbar enter" style={{ ["--i" as string]: 1 }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input id="search" ref={input} type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Buscar por nombre, lugar o tipo… (Trail, San José, ciclismo)" autoComplete="off" aria-label="Buscar actividades"
          onKeyDown={(e) => { if (e.key === "Escape") { setText(""); set({ q: null }); } }} />
        {text && <button className="clear" onClick={() => { setText(""); set({ q: null }); input.current?.focus(); }} aria-label="Borrar búsqueda">×</button>}
      </div>

      <div className="focus-strip enter" role="group" aria-label="Enfoque" style={{ ["--i" as string]: 1 }}>
        {[{ key: "", label: "Todo", Icon: LayoutGrid, color: "var(--blue)", count: undefined as number | undefined },
          ...(groupsQ.data ?? []).map((g) => { const m = GROUP_META[g.key] ?? GROUP_META.other; return { key: g.key, label: g.label, Icon: m.Icon, color: m.color, count: g.count }; })].map((g) => (
          <button key={g.key || "all"} className="strip-cell" aria-pressed={group === g.key} onClick={() => pick(g.key)} style={{ ["--tc" as string]: g.color }}>
            <g.Icon size={18} strokeWidth={2.1} aria-hidden /><span className="strip-label">{g.label}</span>{g.count != null && <span className="n">{g.count}</span>}
          </button>
        ))}
      </div>
      {group && (
        <div className="chips type-pills enter" aria-label="Tipos">
          {typesQ.data?.filter((t) => groupTypes.includes(t.type_key)).map((t) => (
            <button key={t.type_key} className="chip typed" aria-pressed={types.includes(t.type_key)} onClick={() => toggle(t.type_key)} style={{ ["--tc" as string]: typeMeta(t.type_key).color }}>
              <TypeIcon type={t.type_key} size={22} />{typeLabel(t.type_key)}<span className="n">{t.count}</span>
            </button>
          ))}
        </div>
      )}

      <div className="card enter" style={{ ["--i" as string]: 1, padding: "14px 20px", marginBottom: 20 }}>
      <button className="filters-toggle" aria-expanded={open} aria-controls="filters-panel" onClick={() => setOpen((o) => !o)}>
        Filtros{activeCount > 0 && <span className="n">{activeCount}</span>}
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id="filters-panel" className="filters-panel" data-open={open}><div>
      <div className="filters">
        <div className="field"><label htmlFor="from">Desde</label><input id="from" type="date" value={date_from} onChange={(e) => set({ from: e.target.value })} /></div>
        <div className="field"><label htmlFor="to">Hasta</label><input id="to" type="date" value={date_to} onChange={(e) => set({ to: e.target.value })} /></div>
        <div className="field"><label htmlFor="mk">Mín. km</label><input id="mk" type="number" min={0} step={1} value={min_km} onChange={(e) => set({ min_km: e.target.value })} /></div>
      </div>
      </div></div>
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
