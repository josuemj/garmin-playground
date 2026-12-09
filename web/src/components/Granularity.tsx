import { GRANULARITIES, type Granularity } from "../format";
import Tabs from "./Tabs";

export default function GranularityTabs({ value, onChange }: { value: Granularity; onChange: (g: Granularity) => void }) {
  return <Tabs lg label="Periodo" value={value} onChange={onChange} items={GRANULARITIES.map(([k, l]) => [k, l])} />;
}
