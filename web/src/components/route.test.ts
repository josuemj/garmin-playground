import { describe, expect, it } from "vitest";
import type { Samples } from "../api";
import { bearing, buildRoute, gradientExpr, haversine, idxAtDist, lerpAt, mix, PAL_ELE, ptIndexForSample, range } from "./route";

const s = (lat: (number | null)[], lon: (number | null)[]): Samples => ({
  count: lat.length, returned: lat.length, t: lat.map((_, i) => i), lat, lon,
  distance_m: null, hr: lat.map(() => 120), speed: null, altitude: lat.map((_, i) => 100 + i), cadence: null, power: null, temperature: null,
});

describe("route", () => {
  it("haversine ~111 km por grado de latitud", () => {
    expect(haversine({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeGreaterThan(110000);
    expect(haversine({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeLessThan(112000);
  });
  it("buildRoute descarta muestras sin GPS y conserva el índice de muestra", () => {
    const r = buildRoute(s([14, null, 14.001, 14.002], [-90, null, -90, -90]));
    expect(r).toHaveLength(3);
    expect(r.map((p) => p.si)).toEqual([0, 2, 3]);
    expect(r[0].d).toBe(0);
    expect(r[2].d).toBeGreaterThan(r[1].d);
    expect(ptIndexForSample(r, 2)).toBe(1);
  });
  it("lerpAt interpola entre puntos", () => {
    const r = buildRoute(s([0, 0.001], [0, 0]));
    const half = lerpAt(r, r[1].d / 2);
    expect(half.lat).toBeCloseTo(0.0005, 5);
    expect(idxAtDist(r, 0)).toBe(0);
  });
  it("bearing norte y este", () => {
    expect(bearing({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(0);
    expect(bearing({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(90);
  });
  it("gradiente: progreso estrictamente creciente de 0 a 1", () => {
    const lat = Array.from({ length: 50 }, (_, i) => i * 0.0001), lon = lat.map(() => 0);
    const r = buildRoute(s(lat, lon));
    const e = gradientExpr(r, r.map((p) => p.alt), PAL_ELE, 100, 150);
    const prog = e.slice(3).filter((_, i) => i % 2 === 0) as number[];
    expect(prog[0]).toBe(0);
    expect(prog[prog.length - 1]).toBe(1);
    expect(prog.every((v, i) => i === 0 || v > prog[i - 1])).toBe(true);
  });
  it("range ignora outliers y mix acota", () => {
    const v = Array.from({ length: 100 }, (_, i) => i);
    v.push(10000);
    expect(range(v)[1]).toBeLessThan(200);
    expect(mix(PAL_ELE, 5)).toBe(mix(PAL_ELE, 1));
  });
});
