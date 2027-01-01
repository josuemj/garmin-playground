export const TYPE_LABELS: Record<string, string> = {
  running: "Carrera", trail_running: "Trail", treadmill_running: "Cinta", walking: "Caminata",
  hiking: "Senderismo", cycling: "Ciclismo", indoor_cycling: "Ciclismo indoor",
  mountain_biking: "MTB", strength_training: "Fuerza", indoor_cardio: "Cardio indoor",
  elliptical: "Elíptica", open_water_swimming: "Natación", stop_watch: "Cronómetro",
  fitness_equipment: "Fitness", basketball: "Baloncesto",
};
export const typeLabel = (k: string) => TYPE_LABELS[k] ?? k.replace(/_/g, " ");

// Deportes donde se piensa en ritmo (min/km); el resto en km/h
export const usesPace = (k: string) => /running|walking|hiking/.test(k);

export const km = (m: number | null | undefined, d = 1) => (m == null ? "—" : (m / 1000).toFixed(d));

export function duration(s: number | null | undefined): string {
  if (s == null) return "—";
  const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}
export const hours = (s: number) => `${(s / 3600).toFixed(1)} h`;

/** m/s → min/km como "5:12"; null si no hay movimiento real */
export function pace(speed: number | null | undefined): string {
  if (!speed || speed < 0.3) return "—";
  const sec = 1000 / speed, m = Math.floor(sec / 60), s = Math.round(sec % 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, "0")}`;
}
export const kmh = (speed: number | null | undefined) => (speed == null ? "—" : (speed * 3.6).toFixed(1));
export const speedLabel = (k: string, speed: number | null | undefined) =>
  usesPace(k) ? `${pace(speed)} /km` : `${kmh(speed)} km/h`;

export const num = (v: number | null | undefined, d = 0) => (v == null ? "—" : v.toFixed(d));

export const dateShort = (iso: string) =>
  new Date(iso).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" });
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("es", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const weekLabel = (iso: string) =>
  new Date(iso + "T00:00").toLocaleDateString("es", { day: "numeric", month: "short" });

export const monthName = (m: number, long = true) =>
  new Date(2000, m - 1, 1).toLocaleDateString("es", { month: long ? "long" : "short" });
export const monthLabel = (ym: string) => { const [y, m] = ym.split("-").map(Number); return `${monthName(m, false)} ${String(y).slice(2)}`; };
/** variación porcentual; null si no hay base para comparar */
export const pctDelta = (cur: number, prev: number) => (prev > 0 ? ((cur - prev) / prev) * 100 : null);
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** primer y último día del mes (m 1–12) */
export const monthRange = (y: number, m: number) => ({ from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) });

export type Granularity = "week" | "month" | "year";
export const GRANULARITIES: [Granularity, string][] = [["week", "Semana"], ["month", "Mes"], ["year", "Año"]];
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Periodo en curso y el anterior con los MISMOS días transcurridos (nunca contra el periodo completo). */
export function currentVsPrevious(g: Granularity, today = new Date()) {
  const y = today.getFullYear(), m = today.getMonth(), day = today.getDate();
  if (g === "week") {
    const mon = addDays(today, -((today.getDay() + 6) % 7));
    return { cur: { from: ymd(mon), to: ymd(today) }, prev: { from: ymd(addDays(mon, -7)), to: ymd(addDays(today, -7)) },
      curLabel: "Esta semana", prevLabel: "vs semana anterior" };
  }
  if (g === "month") {
    const pm = new Date(y, m - 1, 1), len = new Date(pm.getFullYear(), pm.getMonth() + 1, 0).getDate();
    return { cur: { from: ymd(new Date(y, m, 1)), to: ymd(today) },
      prev: { from: ymd(pm), to: ymd(new Date(pm.getFullYear(), pm.getMonth(), Math.min(day, len))) },
      curLabel: monthName(m + 1), prevLabel: `vs ${monthName(pm.getMonth() + 1)} (1–${Math.min(day, len)})` };
  }
  const len = new Date(y - 1, m + 1, 0).getDate();
  return { cur: { from: `${y}-01-01`, to: ymd(today) }, prev: { from: `${y - 1}-01-01`, to: ymd(new Date(y - 1, m, Math.min(day, len))) },
    curLabel: String(y), prevLabel: `vs ${y - 1} (al ${day} ${monthName(m + 1, false)})` };
}
/** Ventana de un periodo elegido (inicio de semana/mes/año). El periodo en curso se compara con los MISMOS días del anterior;
 *  uno pasado se muestra completo contra el periodo completo anterior. */
export function periodWindow(g: Granularity, start: string, today = new Date()) {
  const now = currentVsPrevious(g, today);
  if (start === now.cur.from) return { ...now, isCurrent: true };
  const [y, m, d] = start.split("-").map(Number);
  const s = new Date(y, m - 1, d);
  if (g === "week") {
    return { cur: { from: start, to: ymd(addDays(s, 6)) }, prev: { from: ymd(addDays(s, -7)), to: ymd(addDays(s, -1)) },
      curLabel: `Semana del ${d} ${monthName(m, false)}`, prevLabel: "vs semana anterior", isCurrent: false };
  }
  if (g === "month") {
    return { cur: { from: start, to: ymd(new Date(y, m, 0)) }, prev: { from: ymd(new Date(y, m - 2, 1)), to: ymd(new Date(y, m - 1, 0)) },
      curLabel: `${monthName(m)} ${y}`, prevLabel: `vs ${monthName(new Date(y, m - 2, 1).getMonth() + 1)}`, isCurrent: false };
  }
  return { cur: { from: start, to: `${y}-12-31` }, prev: { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` }, curLabel: String(y), prevLabel: `vs ${y - 1}`, isCurrent: false };
}
/** Etiqueta corta del eje X para el inicio de un periodo ("2026-12-01") */
export function periodLabel(g: Granularity, start: string): string {
  const d = new Date(start + "T00:00");
  if (g === "year") return String(d.getFullYear());
  if (g === "month") return `${monthName(d.getMonth() + 1, false)} ${String(d.getFullYear()).slice(2)}`;
  return `${d.getDate()} ${monthName(d.getMonth() + 1, false)}`;
}
/** Desde cuándo pedir las barras pequeñas de una tarjeta */
export function sparkFrom(g: Granularity, today = new Date()): string {
  if (g === "week") return ymd(addDays(today, -((today.getDay() + 6) % 7) - 7 * 9));
  if (g === "month") return ymd(new Date(today.getFullYear(), today.getMonth() - 6, 1));
  return `${today.getFullYear() - 3}-01-01`;
}

/** segundos por km → "5:30" */
export const paceSec = (s: number) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
/** "5:30" o "5.5" → segundos por km; null si no es válido */
export function parsePace(t: string): number | null {
  const m = t.trim().match(/^(\d{1,2})(?:[:'](\d{1,2}))?$/);
  if (!m) return null;
  const s = Number(m[1]) * 60 + Number(m[2] ?? 0);
  return s >= 150 && s <= 1500 ? s : null;
}
/** segundos → "1:58:42" o "47:10" */
export const hms = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.round(s % 60); return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`; };
