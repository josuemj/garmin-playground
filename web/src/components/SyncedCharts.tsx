import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Samples } from "../api";
import { usesPace } from "../format";
import { buildSeries, type Point } from "./series";
import { axis, tipStyle } from "./Tooltip";

const mmss = (v: number) => `${Math.floor(v)}:${String(Math.round((v % 1) * 60)).padStart(2, "0")}`.replace(/:60$/, ":00");

type Def = { key: keyof Point; title: string; unit: string; fmt: (v: number) => string; reverse?: boolean; area?: boolean; domain?: [number | string, number | string] };

// Todas las gráficas comparten syncId y el mismo margen/ancho de eje: el cursor cae en la misma x.
export default function SyncedCharts({ samples, typeKey, onHover }: { samples: Samples; typeKey: string; onHover: (i: number | null) => void }) {
  const { points, xUnit } = buildSeries(samples);
  const has = (k: keyof Point) => points.some((p) => p[k] != null);
  const pace = usesPace(typeKey);
  const defs = ([
    has("hr") && { key: "hr", title: "Frecuencia cardíaca", unit: "ppm", fmt: (v) => String(Math.round(v)), domain: ["dataMin - 5", "dataMax + 5"] },
    has("speed") && (pace
      ? { key: "pace", title: "Ritmo", unit: "/km", fmt: mmss, reverse: true, domain: ["dataMin - 0.2", "dataMax + 0.2"] }
      : { key: "speed", title: "Velocidad", unit: "km/h", fmt: (v) => (v * 3.6).toFixed(1) }),
    has("alt") && { key: "alt", title: "Altitud", unit: "m", fmt: (v) => String(Math.round(v)), area: true, domain: ["dataMin - 10", "dataMax + 10"] },
    has("cad") && { key: "cad", title: "Cadencia", unit: pace ? "ppm" : "rpm", fmt: (v) => String(Math.round(v)), domain: ["dataMin - 5", "dataMax + 5"] },
    has("power") && { key: "power", title: "Potencia", unit: "W", fmt: (v) => String(Math.round(v)) },
  ] as (Def | false)[]).filter((d): d is Def => !!d);

  if (!defs.length) return <div className="empty">Esta actividad no tiene series (FC, ritmo o altitud)</div>;

  const M = { top: 8, right: 8, left: 0, bottom: 0 };
  return (
    <div className="chart-stack" onMouseLeave={() => onHover(null)}>
      {defs.map((d, n) => {
        const last = n === defs.length - 1;
        const common = {
          data: points, syncId: "act", syncMethod: "index" as const, margin: M,
          onMouseMove: (s: { activeTooltipIndex?: number | string | null }) => {
            const i = s?.activeTooltipIndex;
            onHover(i == null ? null : Number(i));
          },
        };
        const x = <XAxis dataKey="x" type="number" domain={["dataMin", "dataMax"]} {...axis} axisLine={{ stroke: "rgba(255,255,255,.1)" }} hide={!last} tickFormatter={(v) => `${Number(v).toFixed(xUnit === "km" ? 1 : 0)}`} unit={` ${xUnit}`} height={last ? 24 : 0} />;
        const y = <YAxis {...axis} axisLine={false} width={48} reversed={d.reverse} domain={d.domain} tickFormatter={(v) => d.fmt(Number(v))} allowDecimals={false} />;
        const tip = <Tooltip {...tipStyle} labelFormatter={(v) => `${Number(v).toFixed(2)} ${xUnit}`} formatter={(v) => [`${d.fmt(Number(v))} ${d.unit}`, d.title]} />;
        const grid = <CartesianGrid stroke="rgba(255,255,255,.06)" vertical={false} />;
        return (
          <div key={d.key} className="chart-row">
            <div className="chart-title"><span>{d.title}</span><b>{d.unit}</b></div>
            <div style={{ height: last ? 150 : 120 }}>
              <ResponsiveContainer>
                {d.area ? (
                  <AreaChart {...common}>{grid}{x}{y}{tip}
                    <Area dataKey={d.key} type="monotone" stroke="#fff" strokeWidth={1.25} fill="#fff" fillOpacity={0.08} dot={false} isAnimationActive={false} connectNulls />
                  </AreaChart>
                ) : (
                  <LineChart {...common}>{grid}{x}{y}{tip}
                    <Line dataKey={d.key} type="monotone" stroke="#fff" strokeOpacity={d.key === "hr" ? 1 : 0.85} strokeWidth={1.25} dot={false} isAnimationActive={false} connectNulls />
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>
        );
      })}
    </div>
  );
}
