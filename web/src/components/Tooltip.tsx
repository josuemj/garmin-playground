// Tooltip de Recharts con el estilo del sistema (sin sombras, borde fino)
export const tipStyle = {
  contentStyle: { background: "#1f2228", border: "1px solid rgba(255,255,255,.2)", borderRadius: 0, fontFamily: "var(--font-mono)", fontSize: 12, padding: "6px 10px" },
  labelStyle: { color: "rgba(255,255,255,.5)", marginBottom: 2 },
  itemStyle: { color: "#fff", padding: 0 },
  cursor: { stroke: "rgba(255,255,255,.3)" },
  isAnimationActive: false,
} as const;

export const axis = { stroke: "rgba(255,255,255,.3)", tick: { fill: "rgba(255,255,255,.5)", fontSize: 11, fontFamily: "var(--font-mono)" }, tickLine: false } as const;
