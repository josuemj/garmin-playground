import { useMemo } from "react";

// Curvas de nivel generadas: anillos concéntricos deformados con ruido, como un mapa topográfico.
export default function Contours({ seed = 3 }: { seed?: number }) {
  const paths = useMemo(() => {
    const out: string[] = [];
    const cx = 780, cy = 120;
    for (let k = 1; k <= 16; k++) {
      const r0 = 26 + k * 30, pts: string[] = [];
      for (let a = 0; a <= 360; a += 4) {
        const t = (a * Math.PI) / 180;
        const n = Math.sin(t * 2 + seed + k * 0.17) * 14 + Math.sin(t * 3 - seed * 1.3 + k * 0.1) * 9 + Math.sin(t * 5 + k * 0.4) * 4;
        const r = r0 + n * (0.6 + k * 0.05);
        pts.push(`${(cx + Math.cos(t) * r * 1.5).toFixed(1)},${(cy + Math.sin(t) * r * 0.9).toFixed(1)}`);
      }
      out.push(`M${pts.join("L")}Z`);
    }
    return out;
  }, [seed]);
  return (
    <svg className="contours" viewBox="0 0 1200 420" preserveAspectRatio="xMidYMid slice" aria-hidden>
      {paths.map((d, i) => <path key={i} d={d} fill="none" stroke="#4d7cff" strokeOpacity={i % 4 === 0 ? 0.38 : 0.14} strokeWidth={i % 4 === 0 ? 1.4 : 1} />)}
    </svg>
  );
}
