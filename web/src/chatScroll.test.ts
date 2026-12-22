import { describe, expect, it } from "vitest";
import { nearBottom } from "./chatScroll";

// distance from the bottom = scrollHeight - scrollTop - clientHeight
const el = (scrollHeight: number, scrollTop: number, clientHeight: number) => ({ scrollHeight, scrollTop, clientHeight });

describe("nearBottom", () => {
  it("is true when scrolled exactly to the bottom", () => {
    expect(nearBottom(el(2000, 1500, 500), 80)).toBe(true);
  });

  it("is true while the distance to the bottom is within px", () => {
    expect(nearBottom(el(2000, 1450, 500), 80)).toBe(true); // 50px away
    expect(nearBottom(el(2000, 1421, 500), 80)).toBe(true); // 79px away
  });

  it("is false once the distance to the bottom exceeds px", () => {
    expect(nearBottom(el(2000, 1419, 500), 80)).toBe(false); // 81px away
    expect(nearBottom(el(2000, 300, 500), 80)).toBe(false); // 1200px away
    expect(nearBottom(el(2000, 0, 500), 80)).toBe(false); // top of the thread
  });

  it("uses the px it is given", () => {
    const e = el(2000, 1400, 500); // 100px away
    expect(nearBottom(e, 50)).toBe(false);
    expect(nearBottom(e, 150)).toBe(true);
  });

  it("is true when the content is shorter than the viewport (nothing to scroll)", () => {
    expect(nearBottom(el(300, 0, 500), 80)).toBe(true);
    expect(nearBottom(el(500, 0, 500), 80)).toBe(true);
  });

  it("copes with fractional scroll positions", () => {
    expect(nearBottom(el(2000, 1499.5, 500), 2)).toBe(true);
  });
});
