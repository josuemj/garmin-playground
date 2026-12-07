import { useSearchParams } from "react-router-dom";
import type { Granularity } from "./format";

// Semana por defecto en todas las vistas; ?g=month|year la cambia y viaja en la URL.
export function useGranularity(): [Granularity, (g: Granularity) => void] {
  const [sp, setSp] = useSearchParams();
  const raw = sp.get("g");
  const g: Granularity = raw === "month" || raw === "year" ? raw : "week";
  const set = (next: Granularity) => {
    const n = new URLSearchParams(sp);
    if (next === "week") n.delete("g"); else n.set("g", next);
    setSp(n, { replace: true });
  };
  return [g, set];
}
