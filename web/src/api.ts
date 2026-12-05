// Única fuente de datos del frontend: la API del backend.
export type Activity = {
  id: number; name: string | null; type_key: string; start_time: string;
  duration_s: number | null; moving_duration_s: number | null; distance_m: number | null;
  elevation_gain_m: number | null; elevation_loss_m: number | null;
  avg_speed: number | null; max_speed: number | null; avg_hr: number | null; max_hr: number | null;
  avg_cadence: number | null; avg_power: number | null; calories: number | null;
  aerobic_te: number | null; anaerobic_te: number | null; location_name: string | null;
  total_sets: number | null; total_reps: number | null; hr_zones_s: number[] | null;
  has_samples: boolean; has_gps: boolean;
};
export type Lap = {
  id: number; idx: number; start_t: number | null; duration_s: number | null; distance_m: number | null;
  avg_speed: number | null; max_speed: number | null; avg_hr: number | null; max_hr: number | null;
  avg_cadence: number | null; avg_power: number | null; ascent_m: number | null; descent_m: number | null;
};
export type ActivityDetail = Activity & { laps: Lap[] };
export type Page = { total: number; limit: number; offset: number; items: Activity[] };
export type Week = { week_start: string; km: number; elevation_m: number; seconds: number; sessions: number };
export type Group = { key: string; label: string; types: string[]; count: number };
export type Summary = {
  sessions: number; km: number; seconds: number; elevation_m: number; avg_speed: number | null; avg_hr: number | null;
  longest_km: number; by_type: { type_key: string; sessions: number; km: number; seconds: number }[];
};
export type SeriesPoint = { start: string; km: number; elevation_m: number; seconds: number; sessions: number };
export type Health = { ok: boolean; activities: number; first: string | null; last: string | null };
export type WeightPoint = { day: string; kg: number };
export type TypeCount = { type_key: string; count: number };
export type Samples = {
  count: number; returned: number; t: number[];
  distance_m: (number | null)[] | null; hr: (number | null)[] | null; speed: (number | null)[] | null;
  altitude: (number | null)[] | null; lat: (number | null)[] | null; lon: (number | null)[] | null;
  cadence: (number | null)[] | null; power: (number | null)[] | null; temperature: (number | null)[] | null;
};
export type SyncStatus = { state: "idle" | "running" | "done" | "error"; message: string; new: number; error: string | null; started?: boolean };

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, init);
  } catch {
    throw new Error("API sin respuesta");
  }
  if (!r.ok) throw new Error(`${r.status} ${path}`);
  return r.json();
}

const qs = (o: Record<string, string | number | string[] | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) {
    const val = Array.isArray(v) ? v.filter(Boolean).join(",") : v;
    if (val === undefined || val === null || val === "") continue; // nunca enviar filtros vacíos
    p.set(k, String(val));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
};

export type ActivityFilters = {
  q?: string; group?: string; min_elev?: string; max_elev?: string; max_km?: string; type?: string[]; date_from?: string; date_to?: string; min_km?: string; limit?: number; offset?: number;
};

export const api = {
  activities: (f: ActivityFilters) => req<Page>(`/api/activities${qs({ ...f })}`),
  activity: (id: number) => req<ActivityDetail>(`/api/activities/${id}`),
  samples: (id: number, max = 1200) => req<Samples>(`/api/activities/${id}/samples?max_points=${max}`),
  weekly: (weeks: number, group?: string) => req<Week[]>(`/api/stats/weekly${qs({ weeks, group })}`),
  weight: () => req<WeightPoint[]>(`/api/weight`),
  health: () => req<Health>(`/api/health`),
  groups: () => req<Group[]>(`/api/groups`),
  summary: (f: ActivityFilters) => req<Summary>(`/api/stats/summary${qs({ ...f })}`),
  series: (granularity: string, f: ActivityFilters) => req<SeriesPoint[]>(`/api/stats/series${qs({ granularity, ...f })}`),
  types: () => req<TypeCount[]>(`/api/types`),
  syncStatus: () => req<SyncStatus>(`/api/sync`),
  startSync: () => req<SyncStatus>(`/api/sync`, { method: "POST" }),
};
