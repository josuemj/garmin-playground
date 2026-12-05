import "leaflet/dist/leaflet.css";
import { useEffect } from "react";
import { CircleMarker, MapContainer, Polyline, TileLayer, useMap } from "react-leaflet";
import type { LatLngBoundsExpression, LatLngTuple } from "leaflet";

function Fit({ bounds }: { bounds: LatLngBoundsExpression }) {
  const map = useMap();
  useEffect(() => { map.fitBounds(bounds, { padding: [24, 24] }); }, [map, bounds]);
  return null;
}

export default function RouteMap({ lat, lon, hover }: { lat: (number | null)[]; lon: (number | null)[]; hover: number | null }) {
  const idx: number[] = [];
  lat.forEach((v, i) => { if (v != null && lon[i] != null) idx.push(i); });
  if (idx.length < 2) return null;
  const pts: LatLngTuple[] = idx.map((i) => [lat[i]!, lon[i]!]);
  const lats = pts.map((p) => p[0]), lons = pts.map((p) => p[1]);
  const bounds: LatLngBoundsExpression = [[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]];
  const h = hover != null && lat[hover] != null && lon[hover] != null ? ([lat[hover]!, lon[hover]!] as LatLngTuple) : null;
  return (
    <div className="map-box">
      <MapContainer bounds={bounds} scrollWheelZoom={false} zoomControl style={{ height: "100%" }}>
        <TileLayer className="tiles-dark" attribution="&copy; OpenStreetMap" url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <Polyline positions={pts} pathOptions={{ color: "#fff", weight: 2, opacity: 0.9 }} />
        <CircleMarker center={pts[0]} radius={5} pathOptions={{ color: "#fff", fillColor: "#1f2228", fillOpacity: 1, weight: 2 }} />
        <CircleMarker center={pts[pts.length - 1]} radius={5} pathOptions={{ color: "#fff", fillColor: "#fff", fillOpacity: 1, weight: 2 }} />
        {h && <CircleMarker center={h} radius={7} pathOptions={{ color: "#3b82f6", fillColor: "#fff", fillOpacity: 1, weight: 3 }} />}
        <Fit bounds={bounds} />
      </MapContainer>
    </div>
  );
}
