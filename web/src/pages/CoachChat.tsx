import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, SendHorizontal, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useSearchParams } from "react-router-dom";
import { api, streamChat, type ChatMessage } from "../api";
import CoachTabs from "../components/coach/CoachTabs";

const TOOL_LABEL: Record<string, string> = {
  get_athlete_snapshot: "Revisando tu capacidad", get_activities: "Buscando actividades", get_period_summary: "Resumiendo el periodo",
  get_gym_sessions: "Revisando tu gym", get_weight_history: "Revisando tu peso", pace_to_zone: "Calculando tu zona",
  zone_to_pace: "Calculando ritmos de la zona", predict_race: "Prediciendo la carrera", get_profile: "Leyendo tu perfil",
};
const STARTERS = [
  "Tengo una carrera de 2,500 m D+ el 24 de enero. Hagamos el plan",
  "Planifiquemos la semana que viene",
  "Hoy me siento mal, ¿ajustamos la semana?",
  "Quiero correr a 5:30, ¿en qué zona voy?",
];

type Pending = { user: string; text: string; tools: { name: string; status: string }[]; error?: string };

function ToolPills({ names }: { names: string[] }) {
  if (!names.length) return null;
  return <div className="tool-pills">{names.map((n, i) => <span key={i} className="tool-pill">{TOOL_LABEL[n] ?? n}</span>)}</div>;
}

function Bubble({ m }: { m: ChatMessage }) {
  return (
    <div className={`msg ${m.role}`}>
      {m.role === "assistant" && <ToolPills names={[...new Set(m.tools)]} />}
      <div className="bubble">{m.role === "assistant" ? <div className="md"><Markdown remarkPlugins={[remarkGfm]}>{m.text}</Markdown></div> : m.text}</div>
    </div>
  );
}

export default function CoachChat() {
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const convs = useQuery({ queryKey: ["conversations"], queryFn: api.conversations });
  const cid = Number(sp.get("c")) || null;
  const [text, setText] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [confirmDel, setConfirmDel] = useState<number | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  // sin ?c=: abre la conversación más reciente
  useEffect(() => { if (!cid && convs.data?.length) setSp({ c: String(convs.data[0].id) }, { replace: true }); }, [cid, convs.data, setSp]);

  const msgs = useQuery({
    queryKey: ["coach-messages", cid], queryFn: () => api.chatMessages(cid!), enabled: cid != null,
    refetchInterval: (q) => (q.state.data?.running && !pending ? 2000 : false), // respuesta en curso desde otra pestaña/recarga
  });
  const running = !!pending || !!msgs.data?.running;

  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [msgs.data?.messages.length, pending?.text, pending?.tools.length]);
  useEffect(() => { if (box.current) { box.current.style.height = "auto"; box.current.style.height = Math.min(box.current.scrollHeight, 180) + "px"; } }, [text]);

  async function newChat() {
    const c = await api.createConversation();
    await qc.invalidateQueries({ queryKey: ["conversations"] });
    setSp({ c: String(c.id) });
    box.current?.focus();
  }

  async function send(msg: string) {
    msg = msg.trim();
    if (!msg || running) return;
    let id = cid;
    if (id == null) { const c = await api.createConversation(); id = c.id; setSp({ c: String(id) }, { replace: true }); }
    setText("");
    setPending({ user: msg, text: "", tools: [] });
    try {
      await streamChat(id, msg, (e) => {
        setPending((p) => {
          if (!p) return p;
          if (e.type === "text") return { ...p, text: p.text + e.delta };
          if (e.type === "tool") {
            const tools = e.status === "start" ? [...p.tools, { name: e.name, status: "start" }] : p.tools.map((t) => (t.name === e.name && t.status === "start" ? { ...t, status: e.status } : t));
            return { ...p, tools };
          }
          if (e.type === "error") return { ...p, error: e.message };
          return p;
        });
      });
    } catch (err) {
      setPending((p) => (p ? { ...p, error: err instanceof Error ? err.message : "Error de conexión" } : p));
      await new Promise((r) => setTimeout(r, 0));
    }
    await Promise.all([qc.invalidateQueries({ queryKey: ["coach-messages", id] }), qc.invalidateQueries({ queryKey: ["conversations"] })]);
    setPending((p) => (p?.error ? p : null)); // si hubo error se deja visible hasta el próximo mensaje
  }

  async function rename(id: number, title: string) {
    setRenaming(null);
    if (title.trim()) { await api.renameConversation(id, title.trim()); qc.invalidateQueries({ queryKey: ["conversations"] }); }
  }
  async function remove(id: number) {
    await api.deleteConversation(id);
    setConfirmDel(null);
    await qc.invalidateQueries({ queryKey: ["conversations"] });
    qc.removeQueries({ queryKey: ["coach-messages", id] });
    if (id === cid) setSp({}, { replace: true });
  }

  const history = msgs.data?.messages ?? [];
  const empty = history.length === 0 && !pending;

  return (
    <>
      <CoachTabs />
      <div className="chat-layout">
        <aside className="chat-side card">
          <button className="btn primary" style={{ width: "100%", justifyContent: "center" }} onClick={newChat}><Plus size={15} /> Nuevo chat</button>
          <div className="conv-list">
            {convs.data?.map((c) => (
              <div key={c.id} className={`conv${c.id === cid ? " active" : ""}`}>
                {renaming === c.id ? (
                  <input autoFocus defaultValue={c.title} className="conv-edit" onBlur={(e) => rename(c.id, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") rename(c.id, e.currentTarget.value); if (e.key === "Escape") setRenaming(null); }} aria-label="Nuevo título" />
                ) : (
                  <button className="conv-title" onClick={() => setSp({ c: String(c.id) })} onDoubleClick={() => setRenaming(c.id)} title="Doble clic para renombrar">{c.title}</button>
                )}
                {confirmDel === c.id
                  ? <button className="conv-del confirm" onClick={() => remove(c.id)}>¿Borrar?</button>
                  : <button className="conv-del" onClick={() => setConfirmDel(c.id)} aria-label={`Borrar ${c.title}`}><Trash2 size={14} /></button>}
              </div>
            ))}
            {convs.data?.length === 0 && <p className="muted" style={{ fontSize: 13, padding: 8 }}>Aún no hay conversaciones.</p>}
          </div>
        </aside>

        <section className="chat-main card">
          <div className="chat-scroll">
            {empty && (
              <div className="chat-empty">
                <h2 className="h1" style={{ fontSize: 30 }}>¿Qué entrenamos?</h2>
                <p className="muted">Conozco tu historial, tu FC y tu capacidad. Pregúntame o pídeme un plan.</p>
                <div className="chips" style={{ justifyContent: "center", marginTop: 18 }}>
                  {STARTERS.map((s) => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}
                </div>
              </div>
            )}
            {history.map((m) => <Bubble key={m.id} m={m} />)}
            {pending && (
              <>
                <div className="msg user"><div className="bubble">{pending.user}</div></div>
                <div className="msg assistant">
                  <ToolPills names={pending.tools.map((t) => t.name)} />
                  {pending.text ? <div className="bubble"><div className="md"><Markdown remarkPlugins={[remarkGfm]}>{pending.text}</Markdown></div></div>
                    : !pending.error && <div className="bubble typing" aria-label="Escribiendo"><i /><i /><i /></div>}
                  {pending.error && <div className="error" style={{ marginTop: 8 }}>{pending.error}</div>}
                </div>
              </>
            )}
            <div ref={bottom} />
          </div>
          <form className="composer" onSubmit={(e) => { e.preventDefault(); send(text); }}>
            <textarea ref={box} rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="Escríbele a tu entrenador…" aria-label="Mensaje"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }} />
            <button className="btn primary send" type="submit" disabled={running || !text.trim()} aria-label="Enviar"><SendHorizontal size={17} /></button>
          </form>
        </section>
      </div>
    </>
  );
}
