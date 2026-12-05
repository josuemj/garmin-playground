import { describe, expect, it } from "vitest";
import { duration, kmh, monthRange, pace, pctDelta, speedLabel } from "./format";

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
});
