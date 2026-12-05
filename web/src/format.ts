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
