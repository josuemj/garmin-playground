import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { WeightPoint } from "../api";
import { dateShort } from "../format";
import { useChartTheme } from "./Tooltip";

export default function WeightChart({ data }: { data: WeightPoint[] }) {
  const { C, axis, axisLine, gridStroke, tipStyle } = useChartTheme();
  if (!data.length) return <div className="empty">Sin registros de peso</div>;
  const kgs = data.map((d) => d.kg);
  const lo = Math.floor(Math.min(...kgs) - 1), hi = Math.ceil(Math.max(...kgs) + 1);
  return (
    <div style={{ height: 220 }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid stroke={gridStroke} vertical={false} />
          <XAxis dataKey="day" {...axis} axisLine={axisLine} tickFormatter={(d: string) => new Date(d).toLocaleDateString("es", { day: "numeric", month: "short" })} minTickGap={40} />
          <YAxis {...axis} axisLine={false} width={44} domain={[lo, hi]} />
          <Tooltip {...tipStyle} labelFormatter={(d) => dateShort(String(d))} formatter={(v) => [`${v} kg`, "Peso"]} />
          <Line type="monotone" dataKey="kg" stroke={C.blue} strokeWidth={2.25} dot={false} activeDot={{ r: 5, fill: C.blue, stroke: C.card, strokeWidth: 2 }} animationDuration={500} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
