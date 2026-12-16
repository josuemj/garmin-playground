import type { Conversation } from "./api";

export type ConvGroup = { label: string; items: Conversation[] };

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Agrupa conversaciones (ya ordenadas por reciente) en Hoy / Ayer / Últimos 7 días / Antes. */
export function groupConversations(list: Conversation[], now = new Date()): ConvGroup[] {
  const today = startOfDay(now);
  const groups: ConvGroup[] = [
    { label: "Hoy", items: [] }, { label: "Ayer", items: [] }, { label: "Últimos 7 días", items: [] }, { label: "Antes", items: [] },
  ];
  for (const c of list) {
    const age = c.updated_at ? Math.round((today - startOfDay(new Date(c.updated_at))) / DAY) : Infinity;
    groups[age <= 0 ? 0 : age === 1 ? 1 : age <= 7 ? 2 : 3].items.push(c);
  }
  return groups.filter((g) => g.items.length);
}
