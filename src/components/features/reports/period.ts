// Period presets shared by the server page (initial range) and the client
// filter bar. Plain module — no "use client", so the server may call it.
export type Preset = "1m" | "6m" | "1y" | "custom";

export type Filters = {
  preset: Preset;
  fromIso: string;
  toIso: string;
  physicianId: string | null;
  specialty: string | null;
};

export function presetRange(preset: Exclude<Preset, "custom">, now = new Date()) {
  const to = new Date(now);
  to.setHours(23, 59, 59, 999);
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  if (preset === "1m") from.setMonth(from.getMonth() - 1);
  if (preset === "6m") from.setMonth(from.getMonth() - 6);
  if (preset === "1y") from.setFullYear(from.getFullYear() - 1);
  return { fromIso: from.toISOString(), toIso: to.toISOString() };
}
