import { NavLink } from "react-router-dom";

export default function CoachTabs() {
  return (
    <div className="subnav" role="navigation" aria-label="Coach">
      <NavLink to="/coach" end className="subnav-link">Chat</NavLink>
      <NavLink to="/coach/capacidad" className="subnav-link">Capacidad</NavLink>
    </div>
  );
}
