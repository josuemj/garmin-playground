import type { Samples } from "../api";

export type RoutePt = { lat: number; lon: number; alt: number | null; hr: number | null; spd: number | null; t: number; d: number; si: number };
export type Palette = [number, string][];

export const PAL_ELE: Palette = [[0, "#4f9a6a"], [.35, "#e8d25a"], [.6, "#f08a32"], [.82, "#d63a1f"], [1, "#ffffff"]];
export const PAL_HR: Palette = [[0, "#5aa0ff"], [.35, "#62c46e"], [.6, "#f2cf3a"], [.8, "#ff5a1c"], [1, "#c4102a"]];
export const PAL_SPD: Palette = [[0, "#c4102a"], [.35, "#f08a32"], [.65, "#e8d25a"], [1, "#62c46e"]];

export function haversine(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Muestras con GPS válido → puntos con distancia acumulada sobre la traza (m). `si` = índice en las muestras. */
export function buildRoute(s: Samples): RoutePt[] {
  const out: RoutePt[] = [];
  if (!s.lat || !s.lon) return out;
  s.t.forEach((t, i) => {
    const lat = s.lat![i], lon = s.lon![i];
    if (lat == null || lon == null) return;
    const prev = out[out.length - 1];
    out.push({
      lat, lon, t, si: i,
      alt: s.altitude?.[i] ?? null, hr: s.hr?.[i] ?? null, spd: s.speed?.[i] ?? null,
      d: prev ? prev.d + haversine(prev, { lat, lon }) : 0,
    });
  });
  return out;
}

/** Primer índice con d >= dist (búsqueda binaria) */
export function idxAtDist(pts: RoutePt[], dist: number): number {
  let lo = 0, hi = pts.length - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (pts[m].d < dist) lo = m + 1; else hi = m;
  }
  return lo;
}

/** Posición interpolada a `dist` metros del inicio; `i` es el punto previo (para leer FC, altura…) */
export function lerpAt(pts: RoutePt[], dist: number): { lat: number; lon: number; i: number } {
  const j = idxAtDist(pts, dist);
  if (j === 0) return { lat: pts[0].lat, lon: pts[0].lon, i: 0 };
  const a = pts[j - 1], b = pts[j], span = b.d - a.d || 1, u = Math.min(1, Math.max(0, (dist - a.d) / span));
  return { lat: a.lat + (b.lat - a.lat) * u, lon: a.lon + (b.lon - a.lon) * u, i: j - 1 };
}

export function bearing(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  return (Math.atan2((b.lon - a.lon) * Math.cos(a.lat * rad), b.lat - a.lat) / rad + 360) % 360;
}

/** Mapea el índice de muestra (gráficas) al punto de ruta más cercano */
export function ptIndexForSample(pts: RoutePt[], si: number): number {
  let lo = 0, hi = pts.length - 1;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (pts[m].si < si) lo = m + 1; else hi = m;
  }
  return lo;
}

const hex = (c: string) => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16));
export function mix(pal: Palette, t: number): string {
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < pal.length; i++) {
    if (t <= pal[i][0]) {
      const [a, ca] = pal[i - 1], [b, cb] = pal[i], u = (t - a) / (b - a || 1);
      const x = hex(ca), y = hex(cb);
      return `rgb(${x.map((v, j) => Math.round(v + (y[j] - v) * u)).join(",")})`;
    }
  }
  return pal[pal.length - 1][1];
}

/** Rango robusto (percentil 2–98) para que un pico no aplaste la escala de color */
export function range(values: (number | null)[]): [number, number] {
  const v = values.filter((x): x is number => x != null).sort((a, b) => a - b);
  if (!v.length) return [0, 1];
  const lo = v[Math.floor(v.length * 0.02)], hi = v[Math.min(v.length - 1, Math.floor(v.length * 0.98))];
  return hi > lo ? [lo, hi] : [lo, lo + 1];
}

/** Expresión `line-gradient` de MapLibre: progreso por distancia → color del valor suavizado */
export function gradientExpr(pts: RoutePt[], values: (number | null)[], pal: Palette, lo: number, hi: number): unknown[] {
  const D = pts[pts.length - 1].d || 1;
  const e: unknown[] = ["interpolate", ["linear"], ["line-progress"]];
  let last = -1;
  const n = Math.min(300, pts.length - 1), w = Math.max(2, Math.round(pts.length / n / 2));
  for (let k = 0; k <= n; k++) {
    const i = Math.round((k / n) * (pts.length - 1));
    const prog = k === 0 ? 0 : k === n ? 1 : pts[i].d / D;
    if (prog <= last) continue;
    last = prog;
    let sum = 0, c = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(pts.length - 1, i + w); j++) {
      const x = values[j];
      if (x != null) { sum += x; c++; }
    }
    e.push(prog, mix(pal, ((c ? sum / c : lo) - lo) / (hi - lo)));
  }
  return e;
}
