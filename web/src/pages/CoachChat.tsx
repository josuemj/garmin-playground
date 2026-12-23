import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Maximize2, MoreHorizontal, Minimize2, Mountain, Paperclip, PanelLeft, Plus, Route, SendHorizontal, SquarePen, Trash2, X } from "lucide-react";
import type { ComponentProps } from "react";
import { memo, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useSearchParams } from "react-router-dom";
import { groupConversations } from "../chatGroups";
import { nextPinned } from "../chatScroll";
import { api, streamChat, uploadFile, type Attachment, type ChatMessage, type MsgAttachment } from "../api";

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

type Pending = { user: string; files: MsgAttachment[]; text: string; tools: { name: string; status: string }[]; error?: string };

function ToolPills({ names }: { names: string[] }) {
  if (!names.length) return null;
  return <div className="tool-pills">{names.map((n, i) => <span key={i} className="tool-pill">{TOOL_LABEL[n] ?? n}</span>)}</div>;
}

function Files({ files }: { files?: MsgAttachment[] }) {
  if (!files?.length) return null;
  return (
    <div className="files">
      {files.map((f) => f.kind === "imagen"
        ? <a key={f.id} href={`/api/coach/uploads/${f.id}/file`} target="_blank" rel="noreferrer" className="file-thumb" title={f.name}><img src={`/api/coach/uploads/${f.id}/file`} alt={f.name} /></a>
        : <a key={f.id} href={`/api/coach/uploads/${f.id}/file`} className="file-chip" download><Route size={14} />{f.name}</a>)}
    </div>
  );
}

/** Menú "⋯" de una conversación (por ahora solo Eliminar). */
function ConvMenu({ title, onDelete }: { title: string; onDelete: () => void }) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const close = () => setPos(null);
  useEffect(() => {
    if (!pos) return;
    const away = (e: PointerEvent) => { if (!(e.target as Element).closest(".conv-menu, .conv-more")) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    document.addEventListener("scroll", close, true);
    addEventListener("resize", close);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); document.removeEventListener("scroll", close, true); removeEventListener("resize", close); };
  }, [pos]);
  return (
    <>
      <button type="button" className={`conv-more${pos ? " open" : ""}`} aria-label={`Opciones de ${title}`} aria-haspopup="menu" aria-expanded={!!pos}
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPos(pos ? null : { top: r.bottom + 4 > innerHeight - 56 ? r.top - 44 : r.bottom + 4, right: innerWidth - r.right }); }}>
        <MoreHorizontal size={16} />
      </button>
      {pos && (
        <div className="conv-menu" role="menu" style={{ top: pos.top, right: pos.right }}>
          <button type="button" role="menuitem" className="danger" autoFocus onClick={() => { close(); onDelete(); }}>
            <Trash2 size={14} />Eliminar
          </button>
        </div>
      )}
    </>
  );
}

function Row({ role, children }: { role: "user" | "assistant"; children: React.ReactNode }) {
  return (
    <div className={`msg ${role}`}>
      <span className="avatar" aria-hidden>{role === "user" ? "TÚ" : <Mountain size={18} />}</span>
      <div className="msg-body">
        <div className="who">{role === "user" ? "Tú" : "Entrenador"}</div>
        {children}
      </div>
    </div>
  );
}

// memo: en cada delta solo se vuelve a parsear el texto pendiente, no el historial
// la tabla va envuelta para poder ocupar el ancho completo y desplazarse en horizontal si no cabe
const MD_COMPONENTS = { table: (props: ComponentProps<"table">) => <div className="md-table"><table {...props} /></div> };

const Answer = memo(function Answer({ text }: { text: string }) {
  return <div className="md"><Markdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>{text}</Markdown></div>;
});

const Bubble = memo(function Bubble({ m }: { m: ChatMessage }) {
  return (
    <Row role={m.role}>
      {m.role === "assistant" && <ToolPills names={[...new Set(m.tools)]} />}
      {m.role === "user" && <Files files={m.attachments} />}
      {(m.role === "assistant" || m.text) && <div className="bubble">{m.role === "assistant" ? <Answer text={m.text} /> : m.text}</div>}
    </Row>
  );
});

export default function CoachChat() {
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const convs = useQuery({ queryKey: ["conversations"], queryFn: api.conversations });
  const cid = Number(sp.get("c")) || null;
  const [text, setText] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(0);
  const [fileError, setFileError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [side, setSide] = useState(() => {
    try { return localStorage.getItem("chat-side") !== "0" && innerWidth > 800; } catch { return innerWidth > 800; }
  });
  const toggleSide = () => setSide((v) => { try { localStorage.setItem("chat-side", v ? "0" : "1"); } catch { /* sin almacenamiento */ } return !v; });
  const [big, setBig] = useState(false);
  const [multi, setMulti] = useState(false);
  const hasAtt = files.length > 0 || uploading > 0 || !!fileError;
  const wrapRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const anim = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const pinned = useRef(true); // pegado al final: solo así el streaming baja solo
  const lastTop = useRef(Infinity); // scrollTop del evento anterior (Infinity: el primer evento ya cuenta como subida)
  const box = useRef<HTMLTextAreaElement>(null);

  // sin ?c=: abre la conversación más reciente
  useEffect(() => { if (!cid && convs.data?.length) setSp({ c: String(convs.data[0].id) }, { replace: true }); }, [cid, convs.data, setSp]);

  const msgs = useQuery({
    queryKey: ["coach-messages", cid], queryFn: () => api.chatMessages(cid!), enabled: cid != null,
    refetchInterval: (q) => (q.state.data?.running && !pending ? 2000 : false), // respuesta en curso desde otra pestaña/recarga
  });
  const running = !!pending || !!msgs.data?.running;

  useEffect(() => { pinned.current = true; }, [cid]); // al abrir otra conversación se empieza abajo
  useEffect(() => { if (pinned.current) bottom.current?.scrollIntoView({ block: "end" }); }, [msgs.data?.messages.length, pending?.text, pending?.tools.length]);
  useEffect(() => {
    const t = box.current;
    if (!t) return;
    t.style.height = big ? "" : "auto";
    if (!big) t.style.height = Math.min(t.scrollHeight, 180) + "px";
    // una línea: el texto va en la fila de los botones; al desbordar (o con salto de línea) pasa a la caja de varias líneas.
    // Vuelve a una línea solo con el texto casi vacío, para no oscilar entre los dos anchos.
    const lh = parseFloat(getComputedStyle(t).lineHeight) || 22;
    if (big || text.includes("\n") || t.scrollHeight > lh * 1.6 + 12) setMulti(true);
    else if (text.length < 24) setMulti(false);
  }, [text, big, hasAtt]);

  // Expandir/contraer: la caja ya está en su tamaño final y un clip-path la revela (rápido, solo compositor)
  function toggleBig() {
    const main = mainRef.current, wrap = wrapRef.current;
    if (!main || !wrap || anim.current) return;
    const m = main.getBoundingClientRect();
    const inset = (r: DOMRect) => `inset(${r.top - m.top}px ${m.right - r.right}px 0 ${r.left - m.left}px)`;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timing = { easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" as const };
    if (!big) {
      const from = inset(wrap.getBoundingClientRect());
      flushSync(() => setBig(true));
      if (!reduce) wrap.animate({ clipPath: [from, "inset(0px 0px 0px 0px)"] }, { ...timing, duration: 220 }).onfinish = (e) => (e.target as Animation).cancel();
    } else if (reduce) {
      setBig(false);
    } else {
      flushSync(() => setBig(false)); // mide dónde quedará la caja pequeña y vuelve, sin pintar entre medias
      const to = inset(wrap.getBoundingClientRect());
      flushSync(() => setBig(true));
      anim.current = true;
      const a = wrap.animate({ clipPath: ["inset(0px 0px 0px 0px)", to] }, { ...timing, duration: 180 });
      a.onfinish = () => { flushSync(() => setBig(false)); a.cancel(); anim.current = false; };
    }
    box.current?.focus();
  }

  async function newChat() {
    const c = await api.createConversation();
    await qc.invalidateQueries({ queryKey: ["conversations"] });
    setSp({ c: String(c.id) });
    box.current?.focus();
  }

  async function attach(list: FileList | File[]) {
    setFileError(null);
    for (const f of Array.from(list)) {
      setUploading((n) => n + 1);
      try { const a = await uploadFile(f); setFiles((cur) => [...cur, a]); }
      catch (e) { setFileError(`${f.name || "archivo"}: ${e instanceof Error ? e.message : "no se pudo subir"}`); }
      finally { setUploading((n) => n - 1); }
    }
  }

  async function send(msg: string) {
    msg = msg.trim();
    if ((!msg && !files.length) || running || uploading) return;
    const sent = files;
    let id = cid;
    if (id == null) { const c = await api.createConversation(); id = c.id; setSp({ c: String(id) }, { replace: true }); }
    pinned.current = true; // enviar vuelve a pegar al final (el efecto baja al montar el pending)
    setText("");
    setFiles([]);
    setBig(false);
    setPending({ user: msg, files: sent.map((a) => ({ kind: a.kind === "gpx" ? "gpx" : "imagen", id: a.id, name: a.name })), text: "", tools: [] });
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
      }, sent.map((a) => a.id));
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
    await qc.invalidateQueries({ queryKey: ["conversations"] });
    qc.removeQueries({ queryKey: ["coach-messages", id] });
    if (id === cid) setSp({}, { replace: true });
  }

  const history = msgs.data?.messages ?? [];
  const empty = history.length === 0 && !pending;

  return (
    <>
      <div className={`chat-layout${side ? "" : " side-off"}`}>
        <aside className="chat-side">
          <button className="btn primary" style={{ width: "100%", justifyContent: "center" }} onClick={newChat}><Plus size={15} /> Nuevo chat</button>
          <div className="conv-list">
            {groupConversations(convs.data ?? []).map((g) => (
              <section key={g.label} className="conv-group">
                <h3 className="conv-label">{g.label}</h3>
                {g.items.map((c) => (
                  <div key={c.id} className={`conv${c.id === cid ? " active" : ""}`}>
                    {renaming === c.id ? (
                      <input autoFocus defaultValue={c.title} className="conv-edit" onBlur={(e) => rename(c.id, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") rename(c.id, e.currentTarget.value); if (e.key === "Escape") setRenaming(null); }} aria-label="Nuevo título" />
                    ) : (
                      <button className="conv-title" onClick={() => setSp({ c: String(c.id) })} onDoubleClick={() => setRenaming(c.id)} title="Doble clic para renombrar">{c.title}</button>
                    )}
                    <ConvMenu title={c.title} onDelete={() => remove(c.id)} />
                  </div>
                ))}
              </section>
            ))}
            {convs.data?.length === 0 && <p className="muted" style={{ fontSize: 13, padding: 8 }}>Aún no hay conversaciones.</p>}
          </div>
        </aside>

        <section ref={mainRef} className={`chat-main${drag ? " dragging" : ""}`}
          onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }}
          onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }}
          onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) attach(e.dataTransfer.files); }}>
          <div className="chat-bar">
            <button type="button" className="icon-btn" onClick={toggleSide} aria-label={side ? "Ocultar conversaciones" : "Mostrar conversaciones"} aria-pressed={side} title={side ? "Ocultar conversaciones" : "Mostrar conversaciones"}><PanelLeft size={18} /></button>
            {!side && <button type="button" className="icon-btn" onClick={newChat} aria-label="Nuevo chat" title="Nuevo chat"><SquarePen size={18} /></button>}
          </div>
          {drag && <div className="drop-hint">Suelta tu GPX o imagen aquí</div>}
          <div className="chat-scroll" onScroll={(e) => { const el = e.currentTarget; pinned.current = nextPinned(pinned.current, lastTop.current, el, 80); lastTop.current = el.scrollTop; }}>
            <div className="thread">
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
                  <Row role="user"><Files files={pending.files} />{pending.user && <div className="bubble">{pending.user}</div>}</Row>
                  <Row role="assistant">
                    <ToolPills names={[...new Set(pending.tools.map((t) => t.name))]} />
                    {pending.text ? <div className="bubble"><Answer text={pending.text} /></div>
                      : !pending.error && <div className="bubble typing" aria-label="Escribiendo"><i /><i /><i /></div>}
                    {pending.error && <div className="error" style={{ marginTop: 8 }}>{pending.error}</div>}
                  </Row>
                </>
              )}
              <div ref={bottom} />
            </div>
          </div>
          <div ref={wrapRef} className={`composer-wrap${big ? " big" : ""}`}>
            <form className={`composer${multi ? " multi" : ""}${hasAtt ? " has-att" : ""}`} onSubmit={(e) => { e.preventDefault(); send(text); }}>
              {(files.length > 0 || uploading > 0 || fileError) && (
                <div className="attached" role="list" aria-label="Archivos adjuntos">
                  {files.map((f) => (
                    <div key={f.id} role="listitem" className="att-card">
                      {f.kind === "image"
                        ? <img className="att-thumb" src={`/api/coach/uploads/${f.id}/file`} alt="" />
                        : <span className="att-thumb"><Route size={20} /></span>}
                      <span className="att-text">
                        <b title={f.name}>{f.name}</b>
                        <small>{f.kind === "gpx" ? (f.meta.distance_km ? `GPX · ${String(f.meta.distance_km)} km` : "GPX") : "Imagen"}</small>
                      </span>
                      <button type="button" className="att-x" onClick={() => setFiles((cur) => cur.filter((x) => x.id !== f.id))} aria-label={`Quitar ${f.name}`}><X size={13} /></button>
                    </div>
                  ))}
                  {uploading > 0 && <div className="att-card busy"><span className="spin" aria-hidden /> subiendo…</div>}
                  {fileError && <span className="file-err">{fileError}</span>}
                </div>
              )}
              <button type="button" className="composer-expand" onClick={toggleBig} aria-label={big ? "Contraer" : "Expandir"} aria-pressed={big} title={big ? "Contraer (Esc)" : "Expandir"}>{big ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
              <input ref={picker} type="file" accept=".gpx,image/*" multiple hidden onChange={(e) => { if (e.target.files) attach(e.target.files); e.target.value = ""; }} />
              <textarea ref={box} rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="Escríbele a tu entrenador…" aria-label="Mensaje"
                onKeyDown={(e) => { if (e.key === "Escape" && big) { toggleBig(); return; } if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }}
                onPaste={(e) => { const imgs = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/")); if (imgs.length) { e.preventDefault(); attach(imgs); } }} />
              <button type="button" className="icon-btn attach" onClick={() => picker.current?.click()} aria-label="Adjuntar GPX o imagen" title="Adjuntar GPX o imagen"><Paperclip size={18} /></button>
              <button className="btn primary send" type="submit" disabled={running || uploading > 0 || (!text.trim() && !files.length)} aria-label="Enviar"><SendHorizontal size={17} /></button>
            </form>
            <p className="chat-hint">El entrenador puede equivocarse. Verifica lo importante y consulta a un profesional ante dolor o síntomas.</p>
          </div>
        </section>
      </div>
    </>
  );
}
