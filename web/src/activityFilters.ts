import type { ModalFilters } from "./components/FilterModal";

/** Cuántos filtros finos (los del modal) hay activos: es el número que muestra el botón Filtros. */
export const modalFilterCount = (f: ModalFilters) => [f.date_from, f.date_to, f.min_km].filter(Boolean).length;

/** Valores del modal → parámetros de la URL (vacío = quitar el parámetro). */
export const modalToParams = (v: ModalFilters): Record<string, string | null> =>
  ({ from: v.date_from || null, to: v.date_to || null, min_km: v.min_km || null });
