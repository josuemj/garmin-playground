import { describe, expect, it } from "vitest";
import { modalFilterCount, modalToParams } from "./activityFilters";

describe("filtros de actividades", () => {
  it("cuenta solo los filtros con valor", () => {
    expect(modalFilterCount({ date_from: "", date_to: "", min_km: "" })).toBe(0);
    expect(modalFilterCount({ date_from: "2026-12-01", date_to: "", min_km: "5" })).toBe(2);
  });
  it("traduce el modal a parámetros y quita los vacíos", () => {
    expect(modalToParams({ date_from: "2026-12-01", date_to: "", min_km: "5" })).toEqual({ from: "2026-12-01", to: null, min_km: "5" });
  });
});
