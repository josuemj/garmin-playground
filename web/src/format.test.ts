import { describe, expect, it } from "vitest";
import { hms, parsePace, paceSec, currentVsPrevious, periodWindow, duration, kmh, monthRange, pace, pctDelta, periodLabel, speedLabel } from "./format";

describe("format", () => {
  it("pace m/s → min/km", () => {
    expect(pace(3.3333)).toBe("5:00");
    expect(pace(0)).toBe("—");
    expect(pace(null)).toBe("—");
  });
  it("duration", () => {
    expect(duration(3725)).toBe("1:02:05");
    expect(duration(95)).toBe("1:35");
  });
  it("speed label por deporte", () => {
    expect(speedLabel("running", 3.3333)).toBe("5:00 /km");
    expect(speedLabel("cycling", 10)).toBe(`${kmh(10)} km/h`);
  });
  it("rango de mes y delta", () => {
    expect(monthRange(2026, 2)).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(monthRange(2026, 12).to).toBe("2026-12-31");
    expect(pctDelta(150, 100)).toBe(50);
    expect(pctDelta(5, 0)).toBeNull();
  });
  it("periodo en curso vs anterior con los mismos días", () => {
    const fri = new Date(2026, 11, 4); // viernes 4 dic 2026
    expect(currentVsPrevious("week", fri)).toMatchObject({ cur: { from: "2026-11-30", to: "2026-12-04" }, prev: { from: "2026-11-23", to: "2026-11-27" } });
    expect(currentVsPrevious("month", fri)).toMatchObject({ cur: { from: "2026-12-01", to: "2026-12-04" }, prev: { from: "2026-11-01", to: "2026-11-04" } });
    expect(currentVsPrevious("year", fri)).toMatchObject({ cur: { from: "2026-01-01", to: "2026-12-04" }, prev: { from: "2025-01-01", to: "2025-12-04" } });
    expect(currentVsPrevious("month", new Date(2026, 2, 31)).prev.to).toBe("2026-02-28"); // febrero más corto
  });
  it("etiquetas de periodo", () => {
    expect(periodLabel("year", "2026-01-01")).toBe("2026");
    expect(periodLabel("month", "2026-12-01")).toMatch(/26$/);
  });
  it("ritmos y tiempos", () => {
    expect(parsePace("5:30")).toBe(330);
    expect(parsePace("6")).toBe(360);
    expect(parsePace("abc")).toBeNull();
    expect(parsePace("0:30")).toBeNull();
    expect(paceSec(330)).toBe("5:30");
    expect(hms(7122)).toBe("1:58:42");
    expect(hms(1476)).toBe("24:36");
  });

  it("periodWindow: el periodo en curso usa los días transcurridos; uno pasado va completo contra el anterior", () => {
    const today = new Date(2026, 11, 31); // jueves 31-dic
    expect(periodWindow("week", "2026-12-28", today)).toMatchObject({ isCurrent: true, cur: { from: "2026-12-28", to: "2026-12-31" } });
    expect(periodWindow("week", "2026-12-14", today)).toMatchObject({ isCurrent: false, cur: { from: "2026-12-14", to: "2026-12-20" }, prev: { from: "2026-12-07", to: "2026-12-13" } });
    expect(periodWindow("month", "2026-11-01", today)).toMatchObject({ cur: { from: "2026-11-01", to: "2026-11-30" }, prev: { from: "2026-10-01", to: "2026-10-31" } });
    expect(periodWindow("month", "2026-01-01", today).prev).toEqual({ from: "2025-12-01", to: "2025-12-31" }); // cruza de año
    expect(periodWindow("year", "2025-01-01", today)).toMatchObject({ cur: { from: "2025-01-01", to: "2025-12-31" }, prev: { from: "2024-01-01", to: "2024-12-31" } });
    expect(periodWindow("year", "2026-01-01", today).isCurrent).toBe(true);
  });
});
