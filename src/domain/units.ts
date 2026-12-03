import type { Units } from './types';

export const METRES_PER_KM = 1000;
export const METRES_PER_MILE = 1609.344;
export const FEET_PER_METRE = 3.28084;

/** Kilometres are the default; each person can switch to miles. */
export const DEFAULT_UNITS: Units = 'km';

export function metresPerUnit(units: Units): number {
  return units === 'mi' ? METRES_PER_MILE : METRES_PER_KM;
}

export function unitLabel(units: Units): string {
  return units === 'mi' ? 'mi' : 'km';
}

/** 12345 m -> "12.35 km" (or "7.67 mi"). */
export function formatDistance(metres: number, units: Units, decimals = 2): string {
  const value = metres / metresPerUnit(units);
  return `${value.toFixed(decimals)} ${unitLabel(units)}`;
}

/** Short distances: metres or feet, e.g. elevation. */
export function formatShortDistance(metres: number, units: Units): string {
  return units === 'mi' ? `${Math.round(metres * FEET_PER_METRE)} ft` : `${Math.round(metres)} m`;
}

/** User input "5.2" in their units -> metres (rounded). Returns null for bad input. */
export function parseDistance(input: string, units: Units): number | null {
  const value = Number(input.trim().replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * metresPerUnit(units));
}

/** 3725 -> "1:02:05", 605 -> "10:05". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

/** Accepts "h:mm:ss", "mm:ss" or plain minutes ("45"). Returns null for bad input. */
export function parseDuration(input: string): number | null {
  const parts = input.trim().split(':');
  if (parts.length === 0 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const nums = parts.map(Number);
  let seconds: number;
  if (nums.length === 1) seconds = nums[0] * 60;
  else if (nums.length === 2) seconds = nums[0] * 60 + nums[1];
  else seconds = nums[0] * 3600 + nums[1] * 60 + nums[2];
  if (nums.length > 1 && nums[nums.length - 1] >= 60) return null;
  if (nums.length === 3 && nums[1] >= 60) return null;
  return seconds > 0 ? seconds : null;
}

/** Seconds per km, given distance and duration. */
export function paceSecondsPerKm(distanceM: number, durationS: number): number {
  if (distanceM <= 0) return Infinity;
  return durationS / (distanceM / METRES_PER_KM);
}

/** "5:12 /km" or "8:22 /mi". */
export function formatPace(distanceM: number, durationS: number, units: Units): string {
  if (distanceM <= 0 || durationS <= 0) return '–';
  const perUnit = durationS / (distanceM / metresPerUnit(units));
  return `${formatDuration(perUnit)} /${unitLabel(units)}`;
}
