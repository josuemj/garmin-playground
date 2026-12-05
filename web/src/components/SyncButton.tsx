import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";

// Botón de sync: POST /api/sync y sondeo del estado mientras corre el job.
export default function SyncButton() {
  const qc = useQueryClient();
  const [starting, setStarting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: ["sync"],
    queryFn: api.syncStatus,
    staleTime: 0,
    refetchInterval: (q) => (q.state.data?.state === "running" ? 1200 : false),
  });
  const running = data?.state === "running" || starting;
  const prev = useRef(data?.state);

  useEffect(() => {
    if (prev.current === "running" && data?.state === "done") {
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "sync" });
    }
    prev.current = data?.state;
  }, [data?.state, qc]);

  async function start() {
    setErr(null);
    setStarting(true);
    try {
      qc.setQueryData(["sync"], await api.startSync());
      await qc.invalidateQueries({ queryKey: ["sync"] });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Error");
    } finally {
      setStarting(false);
    }
  }

  const msg = err ?? (data?.state === "error" ? data.error : data?.message) ?? "";
  return (
    <div className="sync">
      {msg && (data?.state !== "idle" || err) && <span className="sync-msg" title={msg} role="status">{msg}</span>}
      <button className="btn primary" onClick={start} disabled={running}>
        {running && <span className="spin" aria-hidden />}
        {running ? "Sincronizando" : "Sincronizar"}
      </button>
    </div>
  );
}
