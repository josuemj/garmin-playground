import { Moon, Sun } from "lucide-react";
import { useEffect } from "react";
import { NavLink, Route, Routes, useNavigate } from "react-router-dom";
import { useTheme } from "./theme";
import ApiBanner from "./components/ApiBanner";
import SyncButton from "./components/SyncButton";
import ActivityDetail from "./pages/ActivityDetail";
import Activities from "./pages/Activities";
import Dashboard from "./pages/Dashboard";
import CoachCapacity from "./pages/CoachCapacity";
import CoachChat from "./pages/CoachChat";
import Focus from "./pages/Focus";

export default function App() {
  const nav = useNavigate();
  const { theme, toggle } = useTheme();
  // "/" abre la búsqueda desde cualquier pantalla
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA|SELECT/.test(t.tagName)) {
        e.preventDefault();
        nav("/activities#buscar");
        document.getElementById("search")?.focus();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [nav]);
  return (
    <>
      <header className="nav">
        <div className="wrap">
          <NavLink to="/" className="brand">
            <svg className="brand-mark" viewBox="0 0 28 28" aria-hidden><path d="M5 20 L11 11 L15 16 L19 8 L23 20" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            <span>Garmin Playground</span>
          </NavLink>
          <NavLink to="/" end className="nav-link">Dashboard</NavLink>
          <NavLink to="/activities" className="nav-link">Actividades</NavLink>
          <NavLink to="/coach" end className="nav-link">Chat</NavLink>
          <NavLink to="/coach/capacidad" className="nav-link">Capacidad</NavLink>
          <NavLink to="/activities#buscar" className="nav-link nav-search" aria-label="Buscar actividades"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg><kbd>/</kbd></NavLink>
          <button className="icon-btn" onClick={toggle} aria-label={theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"} title={theme === "dark" ? "Tema claro" : "Tema oscuro"}>
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <SyncButton />
        </div>
      </header>
      <ApiBanner />
      <main>
        <div className="wrap">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/activities" element={<Activities />} />
            <Route path="/coach" element={<CoachChat />} />
            <Route path="/coach/capacidad" element={<CoachCapacity />} />
            <Route path="/focus/:group" element={<Focus />} />
            <Route path="/activities/:id" element={<ActivityDetail />} />
            <Route path="*" element={<div className="empty">Página no encontrada</div>} />
          </Routes>
        </div>
      </main>
    </>
  );
}
