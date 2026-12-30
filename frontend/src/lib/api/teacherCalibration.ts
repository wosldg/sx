import { apiFetch } from "@/lib/api/client";

export interface CalibrationRow {
  id: string;
  [key: string]: string | number | undefined;
}

export interface CalibrationBootstrap {
  scores: CalibrationRow[];
  adjustments: CalibrationRow[];
  meeting: CalibrationRow[];
  settings: Record<string, string | number>;
}

const BASE = "teacher-calibration";

export function bootstrapCalibration(): Promise<CalibrationBootstrap> {
  return apiFetch<CalibrationBootstrap>(`${BASE}/bootstrap`);
}

export function upsertCalibrationScores(
  rows: Array<Record<string, string | number>>,
): Promise<{ created: number; updated: number }> {
  return apiFetch(`${BASE}/scores`, {
    method: "POST",
    body: JSON.stringify({ rows }),
  });
}

export function patchCalibrationScore(
  id: string,
  payload: Record<string, string | number>,
): Promise<CalibrationRow> {
  return apiFetch(`${BASE}/scores/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteCalibrationScore(id: string): Promise<void> {
  return apiFetch(`${BASE}/scores/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function createCalibrationAdjustment(
  payload: Record<string, string | number>,
): Promise<CalibrationRow> {
  return apiFetch(`${BASE}/adjustments`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function patchCalibrationAdjustment(
  id: string,
  payload: Record<string, string | number>,
): Promise<CalibrationRow> {
  return apiFetch(`${BASE}/adjustments/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteCalibrationAdjustment(id: string): Promise<void> {
  return apiFetch(`${BASE}/adjustments/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function createCalibrationMeeting(
  payload: Record<string, string | number>,
): Promise<CalibrationRow> {
  return apiFetch(`${BASE}/meeting`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function patchCalibrationMeeting(
  id: string,
  payload: Record<string, string | number>,
): Promise<CalibrationRow> {
  return apiFetch(`${BASE}/meeting/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteCalibrationMeeting(id: string): Promise<void> {
  return apiFetch(`${BASE}/meeting/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function saveCalibrationSettings(
  payload: Record<string, string | number>,
): Promise<Record<string, string | number>> {
  return apiFetch(`${BASE}/settings`, {
    method: "PUT",
    body: JSON.stringify({ payload }),
  });
}

export function clearCalibrationDemo(): Promise<{
  status: string;
  settings: Record<string, string | number>;
}> {
  return apiFetch(`${BASE}/clear-demo`, { method: "POST" });
}
