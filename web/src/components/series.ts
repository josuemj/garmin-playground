import type { Samples } from "../api";

export type Point = { x: number; hr: number | null; speed: number | null; pace: number | null; alt: number | null; cad: number | null; power: number | null };

const roll = (v: (number | null)[], w: number) =>
  v.map((_, i) => {
    const s = v.slice(Math.max(0, i - w), i + w + 1).filter((x): x is number => x != null);
    return s.length ? s.reduce((a, b) => a + b, 0) / s.length : null;
  });

/** Columnas de la API → puntos para Recharts. X en km si hay distancia, si no en minutos. */
export function buildSeries(s: Samples): { points: Point[]; xUnit: "km" | "min" } {
  const dist = s.distance_m;
  const useDist = !!dist && (dist[dist.length - 1] ?? 0) > 100;
  const col = (c: (number | null)[] | null) => c ?? s.t.map(() => null);
  const speed = roll(col(s.speed), 2);
  const points = s.t.map((t, i): Point => ({
    x: useDist ? (dist![i] ?? 0) / 1000 : t / 60,
    hr: col(s.hr)[i],
    speed: speed[i],
    // min/km; fuera de 2:30–15:00 es parado/ruido y se corta
    pace: speed[i] && speed[i]! > 1.1 ? 1000 / speed[i]! / 60 : null,
    alt: col(s.altitude)[i],
    cad: (col(s.cadence)[i] ?? 0) > 0 ? col(s.cadence)[i] : null, // 0 = parado
    power: col(s.power)[i],
  }));
  return { points, xUnit: useDist ? "km" : "min" };
}
