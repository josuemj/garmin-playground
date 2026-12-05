import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { WeightPoint } from "../api";
import { dateShort } from "../format";
import { axis, tipStyle } from "./Tooltip";

export default function WeightChart({ data }: { data: WeightPoint[] }) {
  if (!data.length) return <div className="empty">Sin registros de peso</div>;
  const kgs = data.map((d) => d.kg);
  const lo = Math.floor(Math.min(...kgs) - 1), hi = Math.ceil(Math.max(...kgs) + 1);
  return (
    <div style={{ height: 220 }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid stroke="rgba(255,255,255,.06)" vertical={false} />
          <XAxis dataKey="day" {...axis} axisLine={{ stroke: "rgba(255,255,255,.1)" }} tickFormatter={(d: string) => new Date(d).toLocaleDateString("es", { month: "short", year: "2-digit" })} minTickGap={32} />
          <YAxis {...axis} axisLine={false} width={44} domain={[lo, hi]} />
          <Tooltip {...tipStyle} labelFormatter={(d) => dateShort(String(d))} formatter={(v) => [`${v} kg`, "Peso"]} />
          <Line type="monotone" dataKey="kg" stroke="#fff" strokeWidth={1.5} dot={{ r: 2, fill: "#fff", strokeWidth: 0 }} activeDot={{ r: 4 }} animationDuration={500} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
