import { describe, expect, it } from 'vitest';

import { defaultRules, eligibility } from '../challenge';
import {
  DEFAULT_SETTINGS,
  challengeDetailLines,
  duelInviteState,
  duelState,
  headToHead,
  isDeadDuel,
  sameSettings,
  settingsFromChallenge,
  type DuelData,
} from '../duel';
import type { Challenge, Run } from '../types';

const START = '2026-12-01T00:00:00Z';
const END = '2026-12-08T00:00:00Z';
const GRACE = '2026-12-09T00:00:00Z';

function duel(overrides: Partial<Challenge> = {}): Challenge {
  return {
    id: 'd1',
    creatorId: 'me',
    opponentId: 'sam',
    kind: 'duel',
    inviteStatus: 'accepted',
    startMode: 'on_accept',
    title: 'Duel',
    format: 'most_distance',
    rules: defaultRules('most_distance'),
    duration: { unit: 'days', count: 7 },
    startsAt: START,
    endsAt: END,
    graceEndsAt: GRACE,
    timeZone: 'UTC',
    visibility: 'private',
    createdAt: START,
    ...overrides,
  };
}

function run(userId: string, distanceM: number, startTime = '2026-12-03T08:00:00Z'): Run {
  return {
    id: `${userId}-${distanceM}-${startTime}`,
    userId,
    source: 'manual',
    activityType: 'run',
    startTime,
    durationS: 1800,
    distanceM,
    trustLevel: 'manual',
    hasRoute: false,
    attachments: [],
    createdAt: startTime,
  };
}

function data(challenge: Challenge, runs: Run[]): DuelData {
  return {
    challenge,
    participants: ['me', 'sam'].map((userId) => ({
      challengeId: challenge.id,
      userId,
      joinedAt: challenge.startsAt ?? challenge.createdAt,
      status: 'active' as const,
    })),
    runs,
    entries: [],
  };
}

const AFTER = new Date('2026-12-10T00:00:00Z');
const DURING = new Date('2026-12-05T00:00:00Z');

describe('1v1 invites', () => {
  it("doesn't count runs in a 1v1 until it's accepted", () => {
    const c = duel({ inviteStatus: 'pending', startMode: 'now' });
    const p = { challengeId: c.id, userId: 'me', joinedAt: START, status: 'active' as const };
    expect(eligibility(run('me', 5000), c, p)).toEqual({ counts: false, reason: 'duel_not_accepted' });
    expect(eligibility(run('me', 5000), { ...c, inviteStatus: 'accepted' }, p).counts).toBe(true);
    expect(isDeadDuel(duel({ inviteStatus: 'declined' }))).toBe(true);
    expect(isDeadDuel(duel({ inviteStatus: 'pending' }))).toBe(false);
  });

  it('expires a scheduled invite once its start time passes', () => {
    const scheduled = duel({ inviteStatus: 'pending', startMode: 'scheduled' });
    expect(duelInviteState(scheduled, new Date('2026-11-30T00:00:00Z'))).toBe('pending');
    expect(duelInviteState(scheduled, DURING)).toBe('expired');
    // "Start now" invites already started, so they don't expire.
    expect(duelInviteState(duel({ inviteStatus: 'pending', startMode: 'now' }), DURING)).toBe('pending');
    expect(duelInviteState(duel({ inviteStatus: 'declined' }), DURING)).toBe('declined');
  });
});

describe('1v1 results and head-to-head', () => {
  it('decides a duel at the end, or when a race is won', () => {
    const d = data(duel(), [run('me', 8000), run('sam', 5000)]);
    expect(duelState(d, 'me', DURING)).toBe('live');
    expect(duelState(d, 'me', AFTER)).toBe('won');
    expect(duelState(d, 'sam', AFTER)).toBe('lost');

    const race = duel({
      format: 'race_to',
      rules: { ...defaultRules('race_to'), targetM: 5000 },
      duration: null,
      endsAt: undefined,
      graceEndsAt: undefined,
    });
    expect(duelState(data(race, [run('sam', 6000)]), 'me', DURING)).toBe('lost');
    expect(duelState(data(race, [run('sam', 3000)]), 'me', DURING)).toBe('live');
  });

  it('counts a tie as a draw', () => {
    expect(duelState(data(duel(), []), 'me', AFTER)).toBe('draw');
  });

  it('scores wins only, newest first, and finds the open duel', () => {
    const won = data(duel({ id: 'a', createdAt: '2026-11-01T00:00:00Z' }), [run('me', 9000)]);
    const lost = data(duel({ id: 'b', createdAt: '2026-11-10T00:00:00Z' }), [run('sam', 9000)]);
    const draw = data(duel({ id: 'c', createdAt: '2026-11-20T00:00:00Z' }), []);
    const declined = data(duel({ id: 'd', inviteStatus: 'declined', createdAt: '2026-11-25T00:00:00Z' }), []);
    const open = data(
      duel({
        id: 'e',
        inviteStatus: 'pending',
        startMode: 'on_accept',
        startsAt: undefined,
        endsAt: undefined,
        graceEndsAt: undefined,
        createdAt: '2026-12-09T00:00:00Z',
      }),
      [],
    );
    const h = headToHead([won, lost, draw, declined, open], 'me', AFTER);
    expect([h.mine, h.theirs]).toEqual([1, 1]);
    expect(h.history.map((x) => x.challenge.id)).toEqual(['c', 'b', 'a']);
    expect(h.open?.id).toBe('e');
  });

  it('lists the details behind the info button', () => {
    const lines = challengeDetailLines(duel({ startsAt: undefined, endsAt: undefined, graceEndsAt: undefined }), 'km');
    expect(lines[0]).toBe('Format: Most Distance');
    expect(lines).toContain('Starts: as soon as it is accepted');
    expect(lines).toContain('Duration: 7 days');
  });
});

describe('copy last settings', () => {
  it('rebuilds the form from a past challenge', () => {
    const s = settingsFromChallenge(
      duel({
        format: 'race_to',
        rules: { ...defaultRules('race_to'), targetM: 21_100, minDistanceM: 2000 },
        duration: { unit: 'hours', count: 48 },
      }),
      'km',
    );
    expect(s).toMatchObject({
      format: 'race_to',
      target: '21.1',
      cutoffKey: 'custom',
      customUnit: 'hours',
      customAmount: '48',
      minRun: '2',
      startMode: 'on_accept',
    });
    expect(settingsFromChallenge(duel(), 'km').durationKey).toBe('7d');
  });

  it('matches when the settings would make the same challenge', () => {
    const last = settingsFromChallenge(duel(), 'km');
    expect(sameSettings(last, { ...last })).toBe(true);
    expect(sameSettings(last, { ...last, minRun: '1.0' })).toBe(true);
    // A setting the format doesn't use doesn't matter.
    expect(sameSettings(last, { ...last, target: '42' })).toBe(true);
    expect(sameSettings(last, { ...last, durationKey: '14d' })).toBe(false);
    expect(sameSettings(last, { ...last, activities: [...last.activities].reverse() })).toBe(true);
    expect(sameSettings(last, { ...last, activities: ['run'] })).toBe(false);
    expect(sameSettings(last, { ...DEFAULT_SETTINGS })).toBe(false);
  });
});
