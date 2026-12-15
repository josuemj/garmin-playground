import { describe, expect, it } from "vitest";
import { groupConversations } from "./chatGroups";

const c = (id: number, updated_at: string | null) => ({ id, title: `c${id}`, updated_at });

describe("groupConversations", () => {
  const now = new Date(2026, 11, 15, 12, 0);
  it("separa por antigüedad y omite grupos vacíos", () => {
    const g = groupConversations([c(1, "2026-12-15T09:00:00"), c(2, "2026-12-14T23:59:00"), c(3, "2026-12-10T10:00:00"), c(4, "2026-11-01T10:00:00"), c(5, null)], now);
    expect(g.map((x) => [x.label, x.items.map((i) => i.id)])).toEqual([["Hoy", [1]], ["Ayer", [2]], ["Últimos 7 días", [3]], ["Antes", [4, 5]]]);
  });
  it("sin conversaciones no hay grupos", () => expect(groupConversations([], now)).toEqual([]));
});
