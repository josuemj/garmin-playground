import { useLayoutEffect, useRef, useState } from "react";

type Item<T extends string> = [T, string, boolean?];

/** Pestañas segmentadas con indicador que se desliza hacia la opción activa. */
export default function Tabs<T extends string>({ value, onChange, items, label, lg }: {
  value: T; onChange: (v: T) => void; items: Item<T>[]; label: string; lg?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; w: number } | null>(null);
  const shown = items.filter((i) => i[2] !== false);
  const sig = shown.map((i) => i[0] + i[1]).join("|");

  useLayoutEffect(() => {
    const el = root.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    setPos(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
  }, [value, sig]);

  return (
    <div ref={root} className={`tabs${lg ? " lg" : ""}`} role="group" aria-label={label}>
      {pos && <span className="tab-ind" aria-hidden style={{ transform: `translateX(${pos.x}px)`, width: pos.w }} />}
      {shown.map(([k, t]) => <button key={k} className="tab" aria-pressed={value === k} onClick={() => onChange(k)}>{t}</button>)}
    </div>
  );
}
