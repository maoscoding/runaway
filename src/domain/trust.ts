import type { Run, RunSource, TrustLevel } from './types';
import { paceSecondsPerKm } from './units';

/** Faster than 2:50 per km over more than 1 km gets flagged (concept doc, Automatic checks). */
export const PACE_FLAG_S_PER_KM = 170;
export const PACE_FLAG_MIN_DISTANCE_M = 1000;
/** A run over 3x the person's longest in the last 90 days is flagged, not blocked. */
export const OUTLIER_MULTIPLIER = 3;
export const OUTLIER_LOOKBACK_DAYS = 90;
/** Manual runs can be edited for 1 hour; synced runs never. */
export const MANUAL_EDIT_WINDOW_MS = 60 * 60 * 1000;

export const TRUST_LABELS: Record<TrustLevel, { label: string; badge: string }> = {
  verified: { label: 'Verified', badge: '✅' },
  synced: { label: 'Synced', badge: '☑️' },
  manual_proof: { label: 'Manual + proof', badge: '📎' },
  manual: { label: 'Manual', badge: '✏️' },
};

export interface TrustInput {
  source: RunSource;
  hasRoute: boolean;
  /** Synced workouts that were typed into the health app by hand count as manual. */
  enteredByHandInSourceApp?: boolean;
  attachmentCount: number;
}

export function trustLevelFor(input: TrustInput): TrustLevel {
  const isManual = input.source === 'manual' || input.enteredByHandInSourceApp === true;
  if (isManual) return input.attachmentCount > 0 ? 'manual_proof' : 'manual';
  return input.hasRoute ? 'verified' : 'synced';
}

export type RunFlag = 'pace_too_fast' | 'distance_outlier';

/**
 * Automatic checks. Flags never block a run: they mark it for the group to see,
 * and anyone in the challenge can "Question this run".
 */
export function flagsFor(run: Pick<Run, 'distanceM' | 'durationS' | 'startTime'>, history: Run[] = []): RunFlag[] {
  const flags: RunFlag[] = [];
  if (run.distanceM > PACE_FLAG_MIN_DISTANCE_M && paceSecondsPerKm(run.distanceM, run.durationS) < PACE_FLAG_S_PER_KM) {
    flags.push('pace_too_fast');
  }

  const since = Date.parse(run.startTime) - OUTLIER_LOOKBACK_DAYS * 24 * 3600 * 1000;
  const recent = history.filter(
    (r) => Date.parse(r.startTime) >= since && Date.parse(r.startTime) < Date.parse(run.startTime),
  );
  const longest = recent.reduce((max, r) => Math.max(max, r.distanceM), 0);
  if (longest > 0 && run.distanceM > longest * OUTLIER_MULTIPLIER) flags.push('distance_outlier');

  return flags;
}

export function canEditRun(run: Pick<Run, 'source' | 'createdAt'>, now: Date = new Date()): boolean {
  if (run.source !== 'manual') return false;
  return now.getTime() - Date.parse(run.createdAt) <= MANUAL_EDIT_WINDOW_MS;
}
