import { C } from "../theme";

// Tooltip de Recharts: tarjeta blanca, borde fino azulado
export const tipStyle = {
  contentStyle: { background: "#fff", border: `1px solid ${C.line}`, borderRadius: 10, fontFamily: "var(--font-mono)", fontSize: 12, padding: "8px 12px", boxShadow: "0 6px 20px rgba(10,18,48,.08)" },
  labelStyle: { color: C.muted, marginBottom: 2 },
  itemStyle: { color: C.ink, padding: 0 },
  cursor: { stroke: C.blue300 },
  isAnimationActive: false,
} as const;

export const axis = { stroke: C.meta, tick: { fill: C.muted, fontSize: 11, fontFamily: "var(--font-mono)" }, tickLine: false } as const;
export const gridStroke = C.lineSoft;
export const axisLine = { stroke: C.line };
