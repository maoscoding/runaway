import { Platform } from 'react-native';

import type { ActivityType } from '@/domain/types';

/**
 * Optional sync sources. Manual logging is the primary way runs get in; these
 * are secondary options for people who want runs to arrive on their own.
 *
 * Neither is wired up yet:
 * - Apple Health needs a HealthKit library plus a development build (not Expo Go),
 *   and background delivery to wake the app when a workout lands.
 * - Garmin Connect needs approval from Garmin's developer program, then a
 *   server-side webhook (Supabase Edge Function) that receives activities.
 *
 * Strava is deliberately not a source: its API terms forbid showing one user's
 * data to others, so Strava is links only (see src/domain/links.ts).
 */

export interface SyncedWorkout {
  externalId: string;
  activityType: ActivityType;
  startTime: string;
  durationS: number;
  distanceM: number;
  elevationM?: number;
  hasRoute: boolean;
  sourceAppName?: string;
  deviceName?: string;
  /** Typed into the health app by hand rather than recorded: treated as manual. */
  enteredByHand: boolean;
}

export interface ActivitySource {
  id: 'apple_health' | 'garmin_connect';
  name: string;
  description: string;
  /** Whether this source can work on this device at all. */
  supported: boolean;
  /** Whether it's built yet. */
  status: 'not_built' | 'pending_approval' | 'ready';
  connect(): Promise<void>;
  fetchSince(since: Date): Promise<SyncedWorkout[]>;
}

const notYet = (name: string) => async () => {
  throw new Error(`${name} sync isn't available yet. Log runs manually for now.`);
};

export const appleHealth: ActivitySource = {
  id: 'apple_health',
  name: 'Apple Health',
  description: 'Runs from Apple Watch, Nike Run Club, Runna and anything else that writes to Health.',
  supported: Platform.OS === 'ios',
  status: 'not_built',
  connect: notYet('Apple Health'),
  fetchSince: notYet('Apple Health'),
};

export const garminConnect: ActivitySource = {
  id: 'garmin_connect',
  name: 'Garmin Connect',
  description: 'Runs recorded on a Garmin watch.',
  supported: true,
  status: 'pending_approval',
  connect: notYet('Garmin Connect'),
  fetchSince: notYet('Garmin Connect'),
};

export const activitySources: ActivitySource[] = [appleHealth, garminConnect];
