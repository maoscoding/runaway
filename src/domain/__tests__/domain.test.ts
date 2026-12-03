import { describe, expect, it } from 'vitest';

import { challengeStatus, defaultRules, eligibility, rematchWindow } from '../challenge';
import { classifyLink, isProofLink, normaliseLink } from '../links';
import { buildLeaderboard } from '../scoring';
import { longestStreak } from '../scoring/streak';
import { canEditRun, flagsFor, trustLevelFor } from '../trust';
import type { Challenge, ChallengeFormat, Participant, Run } from '../types';
import { formatDistance, formatDuration, formatPace, parseDistance, parseDuration } from '../units';

const START = '2026-12-01T00:00:00Z';
const END = '2026-12-08T00:00:00Z';
const GRACE = '2026-12-09T00:00:00Z';

function challenge(format: ChallengeFormat, overrides: Partial<Challenge> = {}): Challenge {
  return {
    id: 'c1',
    creatorId: 'a',
    title: 'Test',
    format,
    rules: defaultRules(format),
    startsAt: START,
    endsAt: END,
    graceEndsAt: GRACE,
    timeZone: 'Europe/London',
    visibility: 'private',
    createdAt: START,
    ...overrides,
  };
}

function participant(userId: string, joinedAt = START): Participant {
  return { challengeId: 'c1', userId, joinedAt, status: 'active' };
}

let nextId = 0;
function run(userId: string, startTime: string, distanceM: number, overrides: Partial<Run> = {}): Run {
  return {
    id: `r${++nextId}`,
    userId,
    source: 'manual',
    activityType: 'run',
    startTime,
    durationS: Math.round((distanceM / 1000) * 330),
    distanceM,
    trustLevel: 'manual',
    hasRoute: false,
    attachments: [],
    createdAt: startTime,
    ...overrides,
  };
}

describe('units', () => {
  it('formats and parses distance in both units', () => {
    expect(formatDistance(5000, 'km')).toBe('5.00 km');
    expect(formatDistance(1609.344, 'mi')).toBe('1.00 mi');
    expect(parseDistance('5,2', 'km')).toBe(5200);
    expect(parseDistance('1', 'mi')).toBe(1609);
    expect(parseDistance('-1', 'km')).toBeNull();
  });

  it('formats and parses durations and pace', () => {
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(formatDuration(605)).toBe('10:05');
    expect(parseDuration('1:02:05')).toBe(3725);
    expect(parseDuration('25:30')).toBe(1530);
    expect(parseDuration('45')).toBe(2700);
    expect(parseDuration('10:75')).toBeNull();
    expect(formatPace(5000, 1500, 'km')).toBe('5:00 /km');
  });
});

describe('trust and checks', () => {
  it('assigns trust levels', () => {
    expect(trustLevelFor({ source: 'manual', hasRoute: false, attachmentCount: 0 })).toBe('manual');
    expect(trustLevelFor({ source: 'manual', hasRoute: false, attachmentCount: 1 })).toBe('manual_proof');
    expect(trustLevelFor({ source: 'apple_health', hasRoute: true, attachmentCount: 0 })).toBe('verified');
    expect(trustLevelFor({ source: 'apple_health', hasRoute: false, attachmentCount: 0 })).toBe('synced');
    expect(
      trustLevelFor({ source: 'apple_health', hasRoute: false, enteredByHandInSourceApp: true, attachmentCount: 0 }),
    ).toBe('manual');
  });

  it('flags impossible pace and outliers', () => {
    expect(flagsFor({ distanceM: 5000, durationS: 600, startTime: START })).toContain('pace_too_fast');
    expect(flagsFor({ distanceM: 800, durationS: 100, startTime: START })).toEqual([]);
    const history = [run('a', '2026-11-20T08:00:00Z', 5000)];
    expect(flagsFor({ distanceM: 21000, durationS: 7000, startTime: START }, history)).toContain('distance_outlier');
  });

  it('lets manual runs be edited for an hour only', () => {
    const r = run('a', START, 5000);
    expect(canEditRun(r, new Date('2026-12-01T00:59:00Z'))).toBe(true);
    expect(canEditRun(r, new Date('2026-12-01T01:01:00Z'))).toBe(false);
    expect(canEditRun({ ...r, source: 'apple_health' }, new Date(START))).toBe(false);
  });
});

describe('links', () => {
  it('recognises Strava and Garmin activity links as proof', () => {
    expect(classifyLink('https://www.strava.com/activities/123456')).toBe('strava_activity');
    expect(classifyLink('https://connect.garmin.com/modern/activity/987')).toBe('garmin_activity');
    expect(isProofLink('https://youtube.com/watch?v=x')).toBe(false);
    expect(normaliseLink('strava.com/activities/1')).toBe('https://strava.com/activities/1');
    expect(normaliseLink('not a link')).toBeNull();
  });
});

describe('eligibility', () => {
  const c = challenge('most_distance');

  it('counts a normal run', () => {
    expect(eligibility(run('a', '2026-12-02T07:00:00Z', 5000), c, participant('a')).counts).toBe(true);
  });

  it('rejects backdated, late, short and disallowed runs', () => {
    const reason = (r: Run, p = participant('a'), ch = c) => {
      const result = eligibility(r, ch, p);
      return result.counts ? 'counts' : result.reason;
    };
    expect(reason(run('a', '2026-11-30T07:00:00Z', 5000))).toBe('before_window');
    expect(reason(run('a', '2026-12-02T07:00:00Z', 5000), participant('a', '2026-12-03T00:00:00Z'))).toBe(
      'before_joining',
    );
    expect(reason(run('a', '2026-12-08T07:00:00Z', 5000))).toBe('after_window');
    expect(reason(run('a', '2026-12-07T07:00:00Z', 5000, { createdAt: '2026-12-09T01:00:00Z' }))).toBe(
      'arrived_after_grace',
    );
    expect(reason(run('a', '2026-12-02T07:00:00Z', 500))).toBe('too_short');
    expect(reason(run('a', '2026-12-02T07:00:00Z', 5000, { activityType: 'hike' }))).toBe('activity_type');
    const strict = challenge('most_distance', { rules: { ...c.rules, allowManual: false } });
    expect(reason(run('a', '2026-12-02T07:00:00Z', 5000), participant('a'), strict)).toBe('manual_not_allowed');
  });
});

describe('leaderboards', () => {
  it('most distance: highest total wins, fewer runs breaks ties', () => {
    const c = challenge('most_distance');
    const board = buildLeaderboard(
      c,
      [participant('a'), participant('b'), participant('c')],
      [
        run('a', '2026-12-02T07:00:00Z', 5000),
        run('a', '2026-12-03T07:00:00Z', 5000),
        run('b', '2026-12-02T07:00:00Z', 10000),
        run('c', '2026-12-02T07:00:00Z', 3000),
      ],
    );
    expect(board.map((s) => [s.userId, s.rank])).toEqual([
      ['b', 1],
      ['a', 2],
      ['c', 3],
    ]);
    expect(board[2].gapToAbove).toBe(7000);
  });

  it('race to X: first to the target wins even with less total distance', () => {
    const c = challenge('race_to', { rules: { ...defaultRules('race_to'), targetM: 10000 } });
    const board = buildLeaderboard(
      c,
      [participant('a'), participant('b'), participant('c')],
      [
        run('a', '2026-12-02T07:00:00Z', 10000),
        run('b', '2026-12-03T07:00:00Z', 15000),
        run('c', '2026-12-02T07:00:00Z', 9000),
      ],
    );
    expect(board.map((s) => s.userId)).toEqual(['a', 'b', 'c']);
    expect(board[0].finishedAt).toBeDefined();
    expect(board[2].finishedAt).toBeUndefined();
  });

  it('streak: counts qualifying days in the challenge time zone', () => {
    const c = challenge('streak', { rules: { ...defaultRules('streak'), streakDayMinM: 2000 } });
    const board = buildLeaderboard(
      c,
      [participant('a'), participant('b')],
      [
        run('a', '2026-12-02T07:00:00Z', 3000),
        run('a', '2026-12-02T18:00:00Z', 3000),
        run('a', '2026-12-04T07:00:00Z', 3000),
        run('b', '2026-12-02T07:00:00Z', 3000),
        run('b', '2026-12-03T07:00:00Z', 3000),
        run('b', '2026-12-04T07:00:00Z', 1500),
      ],
    );
    expect(board.map((s) => [s.userId, s.value])).toEqual([
      ['b', 2],
      ['a', 2],
    ]);
    expect(board[0].longestStreak).toBe(2);
    expect(longestStreak(['2026-12-01', '2026-12-02', '2026-12-04'])).toBe(2);
  });

  it('leaves out runs a creator excluded, and people with no runs score zero', () => {
    const c = challenge('most_distance');
    const r = run('a', '2026-12-02T07:00:00Z', 5000);
    const board = buildLeaderboard(
      c,
      [participant('a'), participant('b')],
      [r],
      [{ challengeId: 'c1', runId: r.id, status: 'excluded', excludedReason: 'No proof' }],
    );
    expect(board.every((s) => s.value === 0)).toBe(true);
    expect(board.map((s) => s.rank)).toEqual([1, 1]);
  });
});

describe('lifecycle', () => {
  it('moves from scheduled to live to provisional to final', () => {
    const c = challenge('most_distance');
    expect(challengeStatus(c, new Date('2026-11-30T00:00:00Z'))).toBe('scheduled');
    expect(challengeStatus(c, new Date('2026-12-03T00:00:00Z'))).toBe('live');
    expect(challengeStatus(c, new Date('2026-12-08T12:00:00Z'))).toBe('provisional');
    expect(challengeStatus(c, new Date('2026-12-10T00:00:00Z'))).toBe('final');
  });

  it('rematch keeps the window length', () => {
    const w = rematchWindow(challenge('most_distance'), new Date('2026-12-10T00:00:00Z'));
    expect(w.endsAt).toBe('2026-12-17T00:00:00.000Z');
    expect(w.graceEndsAt).toBe('2026-12-18T00:00:00.000Z');
  });
});
