import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Theme = "dark" | "light";

// Paleta para lo que no puede ser CSS (Recharts, canvas, MapLibre). Espejo de styles.css.
const PALETTES = {
  dark: {
    ink: "#eaf0ff", ink2: "#b9c4e3", muted: "#8392b8", meta: "#55628a", line: "#1f2a4d", lineSoft: "#172141",
    card: "#111933", grid: "#2b3b6b", axisLine: "#6a7fb8", tick: "#a9b7dc", blue: "#4d7cff", blue300: "#7fa0ff", mapBg: "#0f1730", tipBg: "#1a2548", tipShadow: "0 8px 24px rgba(0,0,0,.5)",
  },
  light: {
    ink: "#0a1230", ink2: "#44506f", muted: "#7482a3", meta: "#a6b1cc", line: "#e3e9f4", lineSoft: "#eef2f9",
    card: "#ffffff", grid: "#d0d9ea", axisLine: "#71819f", tick: "#4f5c7a", blue: "#2457ff", blue300: "#9fb8ff", mapBg: "#e8eeff", tipBg: "#ffffff", tipShadow: "0 6px 20px rgba(10,18,48,.08)",
  },
};
export type Palette = (typeof PALETTES)["dark"];

// Escala de intensidad (zonas de FC, ritmo, altura): blanco → azul → verde → naranja → rojo (igual en ambos temas).
export const ZONES = ["#cdd6e6", "#3b82f6", "#22c55e", "#f97316", "#ef4444"] as const;

const Ctx = createContext<{ theme: Theme; C: Palette; toggle: () => void }>({ theme: "dark", C: PALETTES.dark, toggle: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === "light" ? "light" : "dark"));
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#090e1d" : "#e7edf8");
    try { localStorage.setItem("theme", theme); } catch { /* sin almacenamiento: no pasa nada */ }
  }, [theme]);
  const toggle = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), []);
  const value = useMemo(() => ({ theme, C: PALETTES[theme], toggle }), [theme, toggle]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useTheme = () => useContext(Ctx);
