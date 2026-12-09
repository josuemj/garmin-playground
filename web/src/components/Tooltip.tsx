import { useTheme } from "../theme";

// Estilo de ejes, rejilla y tooltip de Recharts según el tema activo
export function useChartTheme() {
  const { C } = useTheme();
  return {
    C,
    tipStyle: {
      contentStyle: { background: C.tipBg, border: `1px solid ${C.line}`, borderRadius: 10, fontFamily: "var(--font-mono)", fontSize: 12, padding: "8px 12px", boxShadow: C.tipShadow },
      labelStyle: { color: C.muted, marginBottom: 2 },
      itemStyle: { color: C.ink, padding: 0 },
      cursor: { stroke: C.blue300 },
      isAnimationActive: false,
    } as const,
    axis: { stroke: C.axisLine, tick: { fill: C.tick, fontSize: 11, fontFamily: "var(--font-mono)" }, tickLine: false } as const,
    gridStroke: C.grid,
    axisLine: { stroke: C.axisLine, strokeWidth: 1.5 },
  };
}
