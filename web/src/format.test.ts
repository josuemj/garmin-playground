import { describe, expect, it } from "vitest";
import { duration, kmh, pace, speedLabel } from "./format";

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
});
