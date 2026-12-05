import { useQuery } from "@tanstack/react-query";
import { api } from "../api";

// Aviso global cuando la API no responde; reintenta solo cada 4 s y se quita al volver.
export default function ApiBanner() {
  const h = useQuery({ queryKey: ["health"], queryFn: api.health, retry: false, staleTime: 0, refetchInterval: (q) => (q.state.status === "error" ? 4000 : 60000) });
  if (!h.isError) return null;
  return (
    <div className="api-banner" role="alert">
      <div className="wrap">
        <span><b>La API no responde.</b> Levántala con <code>./dev.sh</code> (o <code>.venv/bin/garmin serve</code>); este aviso se quita solo.</span>
        <button className="btn" onClick={() => h.refetch()}>Reintentar</button>
      </div>
    </div>
  );
}
