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
export type Effort = { seconds: number; date: string; activity_id: number; pace_s_km: number; pace: string };
export type Snapshot = {
  freshness: { today: string; last_activity: string | null; days_since_last: number | null; activities: number };
  volume: { weeks: SeriesPoint[]; avg_km_4w: number; avg_km_12w: number; avg_km_26w: number; avg_elev_4w: number; peak_week_km_26w: number;
    ramp_pct_4w_vs_prev4: number | null; current_week_so_far: { km: number; elevation_m: number; sessions: number } | null };
  consistency: { sessions_per_week_8w: number; empty_weeks_12w: number; longest_gap_days_12w: number };
  records: { longest_run: RecordAct | null; longest_trail: RecordAct | null; max_weekly_elevation: { week: string; elevation_m: number; km: number } | null };
  best_efforts: Record<string, Effort>;
  hr: { max_hr_observed: number | null; max_hr_p95: number | null; max_hr_used: number; max_hr_source: string;
    zones: { zone: number; min_bpm: number; max_bpm: number }[]; zone_time_pct_12w: number[]; easy_pct: number; moderate_pct: number; hard_pct: number };
  efficiency: { band_bpm: number[]; months: { month: string; pace_s_km: number; pace: string; samples: number }[]; trend_s_km_last3_vs_first3: number | null };
  gym: { sessions_per_week_12w: number; sessions_12w: number; last_session: string | null; sets_12w: number; sets_with_weight_pct: number;
    top_exercises_12w: { exercise: string; sets: number; reps: number; max_weight_kg: number | null }[] };
  weight: { latest_kg: number | null; latest_date?: string; change_30d?: number | null; change_90d?: number | null };
  predictions_flat: Record<string, { seconds: number; range_s: number[] }>;
};
export type RecordAct = { id: number; date: string; km: number; elevation_m: number; hours: number };
export type HrZones = { max_hr: number; zones: { zone: number; min_bpm: number; max_bpm: number }[] };
export type CoachProfile = { max_hr: number | null; resting_hr: number | null; notes: string | null; extra: Record<string, unknown> };
export type PaceZone = { ok: boolean; reason?: string; pace?: string; expected_hr?: number; hr_range?: number[]; zone?: number; confidence?: string; note?: string | null; terrain: string };
export type ZonePace = { ok: boolean; reason?: string; zone?: number; hr_range?: number[]; pace_range?: string[]; confidence?: string; note?: string | null };
export type Prediction = { ok: boolean; seconds: number; range_s: number[]; equivalent_km: number; confidence: string; note: string; estimates: { method: string; seconds: number }[] };
export type Conversation = { id: number; title: string; updated_at: string | null };
export type MsgAttachment = { kind: "gpx" | "imagen"; id: string; name: string };
export type ChatMessage = { id: number; role: "user" | "assistant"; text: string; tools: string[]; attachments?: MsgAttachment[]; created_at: string | null };
export type Attachment = { id: string; name: string; kind: "gpx" | "image"; size: number; meta: Record<string, number | boolean | null> };
export type ChatEvent = { type: "text"; delta: string } | { type: "tool"; name: string; status: "start" | "done" | "error" } | { type: "error"; message: string } | { type: "done" };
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
  snapshot: () => req<Snapshot>(`/api/coach/snapshot`),
  profile: () => req<CoachProfile>(`/api/coach/profile`),
  saveProfile: (p: Partial<CoachProfile>) => req<CoachProfile>(`/api/coach/profile`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) }),
  paceToZone: (paceSKm: number, terrain: string) => req<PaceZone>(`/api/coach/pace-to-zone${qs({ pace_s_km: paceSKm, terrain })}`),
  zoneToPace: (zone: number, terrain: string) => req<ZonePace>(`/api/coach/zone-to-pace${qs({ zone, terrain })}`),
  predict: (distanceKm: number, elevationM: number) => req<Prediction>(`/api/coach/predict${qs({ distance_km: distanceKm, elevation_m: elevationM })}`),
  conversations: () => req<Conversation[]>(`/api/coach/conversations`),
  createConversation: () => req<Conversation>(`/api/coach/conversations`, { method: "POST" }),
  renameConversation: (id: number, title: string) => req<Conversation>(`/api/coach/conversations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) }),
  deleteConversation: async (id: number) => { const r = await fetch(`/api/coach/conversations/${id}`, { method: "DELETE" }); if (!r.ok) throw new Error(String(r.status)); },
  chatMessages: (id: number) => req<{ running: boolean; messages: ChatMessage[] }>(`/api/coach/conversations/${id}/messages`),
  hrZones: () => req<HrZones | null>(`/api/hr-zones`),
  groups: () => req<Group[]>(`/api/groups`),
  summary: (f: ActivityFilters) => req<Summary>(`/api/stats/summary${qs({ ...f })}`),
  series: (granularity: string, f: ActivityFilters) => req<SeriesPoint[]>(`/api/stats/series${qs({ granularity, ...f })}`),
  types: () => req<TypeCount[]>(`/api/types`),
  syncStatus: () => req<SyncStatus>(`/api/sync`),
  startSync: () => req<SyncStatus>(`/api/sync`, { method: "POST" }),
};

/** Envía un mensaje y entrega los eventos SSE a medida que llegan. */
export async function uploadFile(file: File): Promise<Attachment> {
  const r = await fetch(`/api/coach/uploads?name=${encodeURIComponent(file.name || "pegado.png")}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
  if (!r.ok) {
    const detail = await r.json().then((j) => j.detail).catch(() => null);
    throw new Error(typeof detail === "string" ? detail : `Error ${r.status}`);
  }
  return r.json();
}

export async function streamChat(id: number, message: string, onEvent: (e: ChatEvent) => void, attachments: string[] = [], signal?: AbortSignal): Promise<void> {
  const r = await fetch(`/api/coach/conversations/${id}/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message, attachments }), signal });
  if (!r.ok) {
    const detail = await r.json().then((j) => j.detail).catch(() => null);
    throw new Error(typeof detail === "string" ? detail : `Error ${r.status}`);
  }
  const reader = r.body!.getReader(), dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
      if (chunk.startsWith("data: ")) onEvent(JSON.parse(chunk.slice(6)) as ChatEvent);
    }
  }
}
