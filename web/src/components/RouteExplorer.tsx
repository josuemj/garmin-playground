import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Samples } from "../api";
import { useTheme } from "../theme";
import { duration, speedLabel } from "../format";
import {
  bearing, buildRoute, gradientExpr, idxAtDist, lerpAt, mix, PAL_ELE, PAL_HR, PAL_SPD, ptIndexForSample, range,
  type Palette, type RoutePt,
} from "./route";

// Vite no resuelve solo el worker de MapLibre
maplibregl.setWorkerUrl(workerUrl);

type View = "2d" | "3d";
type Base = "sat" | "topo" | "dark";
type Color = "ele" | "hr" | "spd";

const PLAY_SECONDS = 90; // el recorrido completo dura esto a 1×
const DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

const makeStyle = (bg: string): maplibregl.StyleSpecification => ({
  version: 8,
  sources: {
    sat: { type: "raster", tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, maxzoom: 18, attribution: "Imágenes © Esri, Maxar, Earthstar Geographics" },
    topo: { type: "raster", tiles: ["a", "b", "c"].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`), tileSize: 256, maxzoom: 17, attribution: "© OpenStreetMap, SRTM · © OpenTopoMap (CC-BY-SA)" },
    dark: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 19, attribution: "© OpenStreetMap" },
    dem: { type: "raster-dem", tiles: [DEM], encoding: "terrarium", tileSize: 256, maxzoom: 14, attribution: "Relieve: Mapzen Terrain Tiles (AWS)" },
    hs: { type: "raster-dem", tiles: [DEM], encoding: "terrarium", tileSize: 256, maxzoom: 14 },
  },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": bg } },
    { id: "sat", type: "raster", source: "sat", paint: { "raster-saturation": -0.1, "raster-contrast": 0.08 } },
    { id: "topo", type: "raster", source: "topo", layout: { visibility: "none" } },
    { id: "dark", type: "raster", source: "dark", layout: { visibility: "none" }, paint: { "raster-saturation": -1, "raster-brightness-max": 0.45, "raster-contrast": 0.25 } },
    { id: "hs", type: "hillshade", source: "hs", paint: { "hillshade-exaggeration": 0.35, "hillshade-shadow-color": "#000" } },
  ],
  sky: { "sky-color": "#7fa9d6", "horizon-color": "#d9e6f2", "fog-color": "#c9d6e2", "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.6, "fog-ground-blend": 0.4 },
});

const pin = (title: string, sub?: string) => {
  const el = document.createElement("div");
  el.className = "ex-pin";
  el.textContent = title;
  if (sub) { const s = document.createElement("small"); s.textContent = sub; el.appendChild(s); }
  return el;
};

const playZoom = (D: number) => (D > 40000 ? 13.4 : D > 15000 ? 14 : D > 5000 ? 14.8 : 15.4);

type Props = { samples: Samples; typeKey: string; startTime: string; hover: number | null };

export default function RouteExplorer({ samples, typeKey, startTime, hover }: Props) {
  const { C, theme } = useTheme();
  const pts = useMemo(() => buildRoute(samples), [samples]);
  const D = pts.length ? pts[pts.length - 1].d : 0;
  const hasAlt = pts.some((p) => p.alt != null), hasHr = pts.some((p) => p.hr != null), hasSpd = pts.some((p) => p.spd != null);

  const [view, setView] = useState<View>("3d");
  const [base, setBase] = useState<Base>("sat");
  const [color, setColor] = useState<Color>(hasAlt ? "ele" : hasHr ? "hr" : "spd");
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [ready, setReady] = useState(false);

  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null);
  const hud = useRef<Record<string, HTMLElement | null>>({});
  const map = useRef<maplibregl.Map | null>(null), dot = useRef<maplibregl.Marker | null>(null);
  const pos = useRef(0), cur = useRef(0), raf = useRef(0), warm = useRef<number>(0), brg = useRef<number | null>(null);
  const live = useRef({ view, color, playing, rate });
  live.current = { view, color, playing, rate };

  const series = useMemo(() => ({
    ele: { vals: pts.map((p) => p.alt), pal: PAL_ELE as Palette, rg: range(pts.map((p) => p.alt)) },
    hr: { vals: pts.map((p) => p.hr), pal: PAL_HR as Palette, rg: range(pts.map((p) => p.hr)) },
    spd: { vals: pts.map((p) => p.spd), pal: PAL_SPD as Palette, rg: range(pts.map((p) => p.spd)) },
  }), [pts]);
  const ser = useRef(series); ser.current = series;

  // ── perfil (canvas) ────────────────────────────────────────────
  const geo = useRef({ L: 44, iw: 1 });
  function drawProfile() {
    const c = cv.current;
    if (!c || !pts.length) return;
    const r = c.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
    const x = c.getContext("2d")!;
    const W = r.width, H = r.height, L = 44, R = 12, T = 12, B = 22, iw = W - L - R, ih = H - T - B;
    geo.current = { L, iw };
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
    const key = hasAlt ? "ele" : hasHr ? "hr" : "spd";
    const yv = series[key].vals, [lo0, hi0] = series[key].rg;
    const pad = (hi0 - lo0) * 0.08, lo = lo0 - pad, hi = hi0 + pad;
    const px = (d: number) => L + (d / (D || 1)) * iw, py = (v: number) => T + (1 - (v - lo) / (hi - lo || 1)) * ih;
    x.font = "10px 'Geist Mono', monospace"; x.fillStyle = C.muted; x.strokeStyle = C.lineSoft; x.lineWidth = 1;
    for (let k = 0; k <= 3; k++) {
      const v = lo + ((hi - lo) * k) / 3; x.beginPath(); x.moveTo(L, py(v)); x.lineTo(L + iw, py(v)); x.stroke();
      x.textAlign = "right"; x.fillText(key === "spd" ? (v * 3.6).toFixed(0) : String(Math.round(v)), L - 6, py(v) + 3);
    }
    const stepKm = [0.5, 1, 2, 5, 10, 20, 50].find((s) => D / 1000 / s <= 8) ?? 100;
    x.textAlign = "center";
    for (let d = 0; d <= D / 1000; d += stepKm) x.fillText(`${d} km`, px(d * 1000), H - 6);
    const cs = series[color];
    const last = yv.findLastIndex((v) => v != null);
    for (let i = 1; i < pts.length; i++) {
      const v = yv[i]; if (v == null) continue;
      const cv_ = cs.vals[i];
      x.fillStyle = mix(cs.pal, ((cv_ ?? cs.rg[0]) - cs.rg[0]) / (cs.rg[1] - cs.rg[0] || 1)); x.globalAlpha = 0.9;
      x.fillRect(px(pts[i - 1].d), py(v), Math.max(1, px(pts[i].d) - px(pts[i - 1].d)) + 0.5, T + ih - py(v));
    }
    x.globalAlpha = 1; x.beginPath(); let started = false;
    for (let i = 0; i <= last; i++) { const v = yv[i]; if (v == null) continue; started ? x.lineTo(px(pts[i].d), py(v)) : x.moveTo(px(pts[i].d), py(v)); started = true; }
    x.strokeStyle = C.ink; x.lineWidth = 1.4; x.stroke();
    const p = pts[cur.current], cx = px(pos.current);
    x.strokeStyle = C.blue; x.lineWidth = 2; x.beginPath(); x.moveTo(cx, T); x.lineTo(cx, T + ih); x.stroke();
    if (yv[cur.current] != null) { x.fillStyle = C.blue; x.strokeStyle = C.card; x.lineWidth = 2; x.beginPath(); x.arc(cx, py(yv[cur.current]!), 5, 0, 7); x.fill(); x.stroke(); }
    void p;
  }

  // ── cursor: marcador + HUD + línea recorrida ───────────────────
  function render(dist: number) {
    if (!pts.length) return;
    pos.current = Math.max(0, Math.min(D, dist));
    const { lat, lon, i } = lerpAt(pts, pos.current);
    cur.current = i;
    dot.current?.setLngLat([lon, lat]);
    const p = pts[i], h = hud.current;
    const set = (k: string, v: string) => { if (h[k]) h[k]!.textContent = v; };
    set("km", (pos.current / 1000).toFixed(2));
    set("alt", p.alt != null ? `${Math.round(p.alt)} m` : "—");
    set("hr", p.hr != null ? `${p.hr} ppm` : "—");
    set("spd", p.spd != null ? speedLabel(typeKey, p.spd) : "—");
    set("clock", new Date(new Date(startTime).getTime() + p.t * 1000).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" }));
    set("el", duration(p.t));
    const m = map.current;
    if (m?.getSource("done")) {
      (m.getSource("done") as maplibregl.GeoJSONSource).setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [...pts.slice(0, i + 1).map((q) => [q.lon, q.lat]), [lon, lat]] } });
    }
    drawProfile();
  }

  function overview(animate: boolean) {
    const m = map.current; if (!m || !pts.length) return;
    const b = new maplibregl.LngLatBounds();
    pts.forEach((p) => b.extend([p.lon, p.lat]));
    const three = live.current.view === "3d";
    m.fitBounds(b, { padding: { top: 60, bottom: three ? 130 : 90, left: 50, right: 50 }, pitch: three ? 60 : 0, bearing: three ? -25 : 0, duration: animate ? 1600 : 0, maxZoom: 16 });
  }

  // ── crear / destruir el mapa ───────────────────────────────────
  useEffect(() => {
    if (!box.current || pts.length < 2) return;
    const m = new maplibregl.Map({
      container: box.current, style: makeStyle(C.mapBg), center: [pts[0].lon, pts[0].lat], zoom: 12, pitch: 60, bearing: -25, maxPitch: 85,
      attributionControl: { compact: true }, cancelPendingTileRequestsWhileZooming: true,
    });
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
    const coords = pts.map((p) => [p.lon, p.lat]);
    m.on("load", () => {
      m.addSource("route", { type: "geojson", lineMetrics: true, data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } } });
      m.addSource("done", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords.slice(0, 2) } } });
      const w = ["interpolate", ["linear"], ["zoom"], 10, 2.5, 15, 7] as maplibregl.ExpressionSpecification;
      m.addLayer({ id: "casing", type: "line", source: "route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#0a1230", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 5, 15, 12], "line-opacity": 0.55 } });
      m.addLayer({ id: "route", type: "line", source: "route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-width": w, "line-gradient": ["interpolate", ["linear"], ["line-progress"], 0, "#fff", 1, "#fff"] } });
      m.addLayer({ id: "done", type: "line", source: "done", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 15, 2.5], "line-opacity": 0.9 } });
      new maplibregl.Marker({ element: pin("Salida", ""), anchor: "bottom" }).setLngLat([pts[0].lon, pts[0].lat]).addTo(m);
      if (hasAlt) {
        const hi = pts.reduce((a, p) => ((p.alt ?? -1e9) > (a.alt ?? -1e9) ? p : a));
        const lo = Math.min(...pts.map((p) => p.alt ?? 1e9));
        if ((hi.alt ?? 0) - lo >= 100) new maplibregl.Marker({ element: pin("Cima", `${Math.round(hi.alt!)} m`), anchor: "bottom" }).setLngLat([hi.lon, hi.lat]).addTo(m);
      }
      const el = document.createElement("div"); el.className = "ex-dot";
      dot.current = new maplibregl.Marker({ element: el }).setLngLat(coords[0] as [number, number]).addTo(m);
      overview(false);
      setReady(true);
    });
    const ro = new ResizeObserver(() => drawProfile());
    if (cv.current) ro.observe(cv.current);
    return () => {
      cancelAnimationFrame(raf.current); clearTimeout(warm.current); ro.disconnect();
      setReady(false); setPlaying(false); map.current = null; dot.current = null; m.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pts]);

  // ── 2D / 3D ────────────────────────────────────────────────────
  useEffect(() => {
    const m = map.current; if (!m || !ready || !m.getSource("dem")) return;
    if (view === "3d") m.setTerrain({ source: "dem", exaggeration: 1.4 }); else m.setTerrain(null);
    if (!live.current.playing) overview(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, ready]);

  useEffect(() => {
    const m = map.current; if (!m || !ready || !m.getLayer("dark")) return;
    (["sat", "topo", "dark"] as Base[]).forEach((b) => m.setLayoutProperty(b, "visibility", b === base ? "visible" : "none"));
  }, [base, ready]);

  useEffect(() => {
    const m = map.current; if (!m || !ready || !m.getLayer("route")) return;
    const s = series[color];
    m.setPaintProperty("route", "line-gradient", gradientExpr(pts, s.vals, s.pal, s.rg[0], s.rg[1]) as maplibregl.ExpressionSpecification);
    drawProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [color, ready, series]);

  // cambio de tema: fondo del mapa y colores del perfil
  useEffect(() => {
    const m = map.current;
    if (m && ready && m.getLayer("bg")) m.setPaintProperty("bg", "background-color", C.mapBg);
    drawProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, ready]);

  useEffect(() => { if (ready) render(0); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ready]);

  // cursor de las gráficas sincronizadas → marcador (solo si no se está reproduciendo)
  useEffect(() => {
    if (!ready || playing || hover == null) return;
    render(pts[ptIndexForSample(pts, hover)].d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hover]);

  // ── recorrido ──────────────────────────────────────────────────
  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    if (!playing) { cancelAnimationFrame(raf.current); clearTimeout(warm.current); return; }
    if (pos.current >= D) pos.current = 0;
    const three = live.current.view === "3d", zoom = playZoom(D);
    brg.current = null;
    const start = lerpAt(pts, pos.current);
    m.easeTo({ center: [start.lon, start.lat], zoom, pitch: three ? 68 : 0, bearing: three ? m.getBearing() : 0, duration: 1100 });
    let last = 0;
    const step = (t: number) => {
      const dt = last ? Math.min(0.1, (t - last) / 1000) : 0; last = t;
      const next = Math.min(D, pos.current + dt * (D / PLAY_SECONDS) * live.current.rate);
      render(next);
      const a = lerpAt(pts, next), b = lerpAt(pts, Math.min(D, next + Math.max(150, D * 0.012)));
      const lv = live.current.view === "3d";
      let tb = 0;
      if (lv) {
        tb = bearing(a, b);
        const cb = brg.current ?? m.getBearing();
        brg.current = cb + (((tb - cb + 540) % 360) - 180) * Math.min(1, dt * 0.9);
      }
      m.jumpTo({ center: [a.lon, a.lat], bearing: lv ? (brg.current ?? 0) : 0, pitch: lv ? 68 : 0, zoom });
      if (next >= D) { setPlaying(false); return; }
      raf.current = requestAnimationFrame(step);
    };
    warm.current = window.setTimeout(() => { raf.current = requestAnimationFrame(step); }, 1150);
    return () => { cancelAnimationFrame(raf.current); clearTimeout(warm.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, ready]);

  // ── perfil: seek ───────────────────────────────────────────────
  const distAt = (e: React.PointerEvent) => {
    const r = cv.current!.getBoundingClientRect();
    return Math.max(0, Math.min(D, ((e.clientX - r.left - geo.current.L) / geo.current.iw) * D));
  };
  const onMove = (e: React.PointerEvent) => { if (!playing && ready) render(distAt(e)); };
  const onClick = (e: React.PointerEvent) => {
    if (!ready) return;
    const d = distAt(e); render(d);
    if (!playing) { const p = lerpAt(pts, d); map.current?.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.current.getZoom(), playZoom(D)), pitch: view === "3d" ? 68 : 0, duration: 1200 }); }
  };

  if (pts.length < 2 || D < 30) return null;
  const Tabs = <T extends string>({ value, on, items, label }: { value: T; on: (v: T) => void; items: [T, string, boolean?][]; label: string }) => (
    <div className="tabs" role="group" aria-label={label}>
      {items.filter((i) => i[2] !== false).map(([k, t]) => <button key={k} className="tab" aria-pressed={value === k} onClick={() => on(k)}>{t}</button>)}
    </div>
  );
  const ref = (k: string) => (el: HTMLElement | null) => { hud.current[k] = el; };

  return (
    <div className="explorer">
      <div className="ex-bar">
        <button className="btn primary" onClick={() => setPlaying((p) => !p)} disabled={!ready} aria-pressed={playing}>{playing ? "❚❚ Pausa" : "▶ Recorrido"}</button>
        <Tabs label="Velocidad" value={String(rate) as "1"} on={(v) => setRate(Number(v))} items={[["1", "1×"], ["2", "2×"], ["4", "4×"], ["8", "8×"]]} />
        <Tabs label="Vista" value={view} on={setView} items={[["2d", "2D"], ["3d", "3D"]]} />
        <Tabs label="Color de la ruta" value={color} on={setColor} items={[["ele", "Altura", hasAlt], ["hr", "Pulso", hasHr], ["spd", "Ritmo", hasSpd]]} />
        <Tabs label="Mapa base" value={base} on={setBase} items={[["sat", "Satélite"], ["topo", "Topo"], ["dark", "Mapa"]]} />
        <button className="btn spacer" onClick={() => { setPlaying(false); overview(true); }} disabled={!ready}>Vista general</button>
      </div>
      <div className="ex-map">
        <div ref={box} style={{ position: "absolute", inset: 0 }} />
        <div className="ex-hud" aria-live="off">
          <div>km<b ref={ref("km")}>0.00</b></div>
          {hasAlt && <div>altura<b ref={ref("alt")}>—</b></div>}
          {hasHr && <div>FC<b ref={ref("hr")}>—</b></div>}
          {hasSpd && <div>{/running|walking|hiking/.test(typeKey) ? "ritmo" : "vel."}<b ref={ref("spd")}>—</b></div>}
          <div>hora<b ref={ref("clock")}>—</b></div>
          <div>transcurrido<b ref={ref("el")}>—</b></div>
        </div>
      </div>
      <div className="ex-prof">
        <canvas ref={cv} aria-label="Perfil de la actividad: haz clic para saltar a ese punto" onPointerMove={onMove} onClick={onClick as never} />
      </div>
    </div>
  );
}
