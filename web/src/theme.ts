// Paleta única para lo que no puede ser CSS (Recharts, canvas, MapLibre). Espejo de styles.css.
export const C = {
  ink: "#0a1230", ink2: "#44506f", muted: "#7482a3", meta: "#a6b1cc",
  line: "#e3e9f4", lineSoft: "#eef2f9",
  blue: "#2457ff", blue600: "#1a43d6", blue300: "#9fb8ff", blue200: "#cfdcff", blue100: "#e8eeff",
  navy: "#08133d",
} as const;

// Escala de intensidad (zonas de FC, ritmo, altura): blanco → azul → verde → naranja → rojo.
// El azul de marca (C.blue) queda para botones y UI; esto es solo para datos.
export const ZONES = ["#cdd6e6", "#3b82f6", "#22c55e", "#f97316", "#ef4444"] as const;
