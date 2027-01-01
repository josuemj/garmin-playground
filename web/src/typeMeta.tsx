import { Activity, Bike, Dumbbell, Footprints, Gauge, HeartPulse, Mountain, MountainSnow, PersonStanding, Timer, Trophy, Waves, Zap, type LucideIcon } from "lucide-react";

// Identidad visual por tipo de actividad: ícono + color propio.
export const TYPE_META: Record<string, { Icon: LucideIcon; color: string }> = {
  running: { Icon: Footprints, color: "#ff5a36" },
  trail_running: { Icon: MountainSnow, color: "#0f9d58" },
  treadmill_running: { Icon: Gauge, color: "#f59e0b" },
  walking: { Icon: PersonStanding, color: "#14b8a6" },
  hiking: { Icon: Mountain, color: "#65a30d" },
  cycling: { Icon: Bike, color: "#0ea5e9" },
  indoor_cycling: { Icon: Bike, color: "#0369a1" },
  mountain_biking: { Icon: Bike, color: "#b45309" },
  strength_training: { Icon: Dumbbell, color: "#e11d48" },
  indoor_cardio: { Icon: HeartPulse, color: "#db2777" },
  elliptical: { Icon: Activity, color: "#be185d" },
  open_water_swimming: { Icon: Waves, color: "#06b6d4" },
  stop_watch: { Icon: Timer, color: "#64748b" },
  fitness_equipment: { Icon: Zap, color: "#475569" },
  basketball: { Icon: Trophy, color: "#f97316" },
};
const FALLBACK = { Icon: Activity, color: "#64748b" };
export const typeMeta = (k: string) => TYPE_META[k] ?? FALLBACK;

export function TypeIcon({ type, size = 36 }: { type: string; size?: number }) {
  const { Icon, color } = typeMeta(type);
  return (
    <span className="type-icon" style={{ width: size, height: size, color, background: `color-mix(in srgb, ${color} var(--icon-mix), var(--card))` }} aria-hidden>
      <Icon size={Math.round(size * 0.52)} strokeWidth={2.1} />
    </span>
  );
}

// Colores y presentación de cada enfoque del dashboard
export const GROUP_META: Record<string, { Icon: LucideIcon; color: string; big: "km" | "seconds" | "sessions"; blurb: string }> = {
  running: { Icon: Footprints, color: "#ff5a36", big: "km", blurb: "Running, trail y cinta" },
  walking: { Icon: PersonStanding, color: "#14b8a6", big: "seconds", blurb: "Caminata y senderismo, aparte de correr" },
  cycling: { Icon: Bike, color: "#0ea5e9", big: "seconds", blurb: "Ruta, indoor y MTB" },
  other: { Icon: Dumbbell, color: "#e11d48", big: "sessions", blurb: "Fuerza, cardio, elíptica y más" },
};
