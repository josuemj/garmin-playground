import { describe, expect, it } from "vitest";
import { nextPinned } from "./chatScroll";

// distance from the bottom = scrollHeight - scrollTop - clientHeight
const el = (scrollHeight: number, scrollTop: number, clientHeight: number) => ({ scrollHeight, scrollTop, clientHeight });

describe("nextPinned", () => {
  it("pins whenever the user is within px of the bottom, whatever the previous state", () => {
    expect(nextPinned(false, 1500, el(2000, 1450, 500), 80)).toBe(true); // 50px away, scrolled up a little
    expect(nextPinned(false, 0, el(2000, 1500, 500), 80)).toBe(true);
    expect(nextPinned(true, 1500, el(2000, 1420, 500), 80)).toBe(true); // exactly 80px away
  });

  it("unpins when scrollTop decreased and the user is beyond px from the bottom", () => {
    expect(nextPinned(true, 1500, el(2000, 300, 500), 80)).toBe(false);
    expect(nextPinned(true, 1500, el(2000, 1419, 500), 80)).toBe(false); // 81px away, moved up by 81
  });

  it("unpins on the very first scroll event when it already is far from the bottom (lastTop = Infinity)", () => {
    expect(nextPinned(true, Infinity, el(2000, 300, 500), 80)).toBe(false);
  });

  it("keeps the pin on a stale event: scrollTop unchanged while the thread grew past px", () => {
    expect(nextPinned(true, 1500, el(2100, 1500, 500), 80)).toBe(true); // 100px away, not a decrease
  });

  it("keeps the pin when scrollTop increased but is still beyond px from the bottom", () => {
    expect(nextPinned(true, 300, el(2000, 600, 500), 80)).toBe(true);
  });

  it("does not re-pin on its own: stays unpinned while the user is far from the bottom and not moving up", () => {
    expect(nextPinned(false, 300, el(2000, 300, 500), 80)).toBe(false);
    expect(nextPinned(false, 300, el(2000, 600, 500), 80)).toBe(false);
  });
});
