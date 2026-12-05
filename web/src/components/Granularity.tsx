import { GRANULARITIES, type Granularity } from "../format";

export default function GranularityTabs({ value, onChange }: { value: Granularity; onChange: (g: Granularity) => void }) {
  return (
    <div className="tabs lg" role="group" aria-label="Periodo">
      {GRANULARITIES.map(([k, l]) => <button key={k} className="tab" aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  );
}
