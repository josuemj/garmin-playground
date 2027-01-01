import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type ModalFilters = { date_from: string; date_to: string; min_km: string };

/** Filtros finos (fechas y distancia mínima) en un modal; se aplican con el botón, no al teclear. */
export default function FilterModal({ open, value, onApply, onClose }: {
  open: boolean; value: ModalFilters; onApply: (v: ModalFilters) => void; onClose: () => void;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (open && !d.open) { setDraft(value); d.showModal(); }
    if (!open && d.open) d.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = (k: keyof ModalFilters, v: string) => setDraft((d) => ({ ...d, [k]: v }));
  return (
    <dialog ref={dlg} className="modal" aria-labelledby="fm-title" onClose={onClose}
      onClick={(e) => { if (e.target === dlg.current) onClose(); }}>
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); onApply(draft); }}>
        <div className="modal-head">
          <h2 id="fm-title" className="h2">Filtros</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div className="field"><label htmlFor="fm-from">Desde</label><input id="fm-from" type="date" value={draft.date_from} onChange={(e) => set("date_from", e.target.value)} /></div>
          <div className="field"><label htmlFor="fm-to">Hasta</label><input id="fm-to" type="date" value={draft.date_to} onChange={(e) => set("date_to", e.target.value)} /></div>
          <div className="field"><label htmlFor="fm-km">Distancia mínima (km)</label><input id="fm-km" type="number" min={0} step={1} value={draft.min_km} onChange={(e) => set("min_km", e.target.value)} /></div>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" onClick={() => setDraft({ date_from: "", date_to: "", min_km: "" })}>Limpiar</button>
          <button type="submit" className="btn primary">Aplicar</button>
        </div>
      </form>
    </dialog>
  );
}
