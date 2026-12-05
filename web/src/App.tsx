import { NavLink, Route, Routes } from "react-router-dom";
import SyncButton from "./components/SyncButton";
import ActivityDetail from "./pages/ActivityDetail";
import Activities from "./pages/Activities";
import Dashboard from "./pages/Dashboard";

export default function App() {
  return (
    <>
      <header className="nav">
        <div className="wrap">
          <NavLink to="/" className="brand">Garmin / Playground</NavLink>
          <NavLink to="/" end className="nav-link">Dashboard</NavLink>
          <NavLink to="/activities" className="nav-link">Actividades</NavLink>
          <SyncButton />
        </div>
      </header>
      <main>
        <div className="wrap">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/activities" element={<Activities />} />
            <Route path="/activities/:id" element={<ActivityDetail />} />
            <Route path="*" element={<div className="empty">Página no encontrada</div>} />
          </Routes>
        </div>
      </main>
    </>
  );
}
