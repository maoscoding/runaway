import { describe, expect, it } from 'vitest';

import {
  canJoin,
  canStartNow,
  challengeStatus,
  countdownParts,
  countdownTarget,
  durationLabel,
  defaultRules,
  eligibility,
  endFor,
  initialWindow,
  parseCustomDuration,
  rematchWindow,
  timeLeftLabel,
} from '../challenge';
import { classifyLink, hasStravaLink, isProofLink, isStravaActivityLink, normaliseLink } from '../links';
import { buildLeaderboard } from '../scoring';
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
    duration: { unit: 'days', count: 7 },
    startsAt: START,
    endsAt: END,
    graceEndsAt: GRACE,
    timeZone: 'Europe/London',
    visibility: 'private',
    kind: 'group',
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

  it('only checks that a link is a Strava activity link', () => {
    expect(isStravaActivityLink('https://www.strava.com/activities/123456')).toBe(true);
    expect(isStravaActivityLink('strava.com/activities/1')).toBe(true);
    expect(isStravaActivityLink('https://strava.app.link/AbC123')).toBe(true);
    expect(isStravaActivityLink('https://www.strava.com/athletes/42')).toBe(false);
    expect(isStravaActivityLink('https://strava.com.evil.example/activities/1')).toBe(false);
    expect(isStravaActivityLink('https://connect.garmin.com/modern/activity/987')).toBe(false);
    expect(
      hasStravaLink([
        { kind: 'photo', url: 'https://www.strava.com/activities/1' },
        { kind: 'link', url: 'https://www.parkrun.org.uk/' },
      ]),
    ).toBe(false);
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
  });

  it('counts a run that finished after the start, even if it began just before', () => {
    // Created the challenge mid-run, then logged the run straight away.
    const mid = challenge('most_distance', { startsAt: '2026-12-02T07:10:00Z' });
    const r = run('a', '2026-12-02T07:00:00Z', 5000);
    expect(eligibility(r, mid, participant('a', '2026-12-02T07:10:00Z')).counts).toBe(true);
  });

  it('with "Require Strava link" on, counts only runs with a Strava activity link', () => {
    const strict = challenge('most_distance', { rules: { ...c.rules, requireStravaLink: true } });
    const link = (url: string) => ({ id: 'l', runId: 'r', kind: 'link' as const, url, order: 0 });
    const reason = (r: Run) => {
      const result = eligibility(r, strict, participant('a'));
      return result.counts ? 'counts' : result.reason;
    };
    expect(reason(run('a', '2026-12-02T07:00:00Z', 5000))).toBe('strava_link_required');
    expect(reason(run('a', '2026-12-02T07:00:00Z', 5000, { attachments: [link('https://www.parkrun.org.uk/')] }))).toBe(
      'strava_link_required',
    );
    // The stats aren't compared with Strava: any Strava activity link is enough.
    expect(
      reason(run('a', '2026-12-02T07:00:00Z', 5000, { attachments: [link('https://www.strava.com/activities/9')] })),
    ).toBe('counts');
  });

  it('counts nothing until a "Start later" challenge is started', () => {
    const waiting = challenge('most_distance', { startsAt: undefined, endsAt: undefined, graceEndsAt: undefined });
    const result = eligibility(run('a', '2026-12-02T07:00:00Z', 5000), waiting, participant('a'));
    expect(result).toEqual({ counts: false, reason: 'not_started' });
  });

  it('race with no time limit counts runs any time after the start', () => {
    const open = challenge('race_to', { duration: null, endsAt: undefined, graceEndsAt: undefined });
    expect(eligibility(run('a', '2027-06-01T07:00:00Z', 5000), open, participant('a')).counts).toBe(true);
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

  it('most activities: most qualifying runs wins, total distance breaks ties', () => {
    const c = challenge('most_activities', { rules: { ...defaultRules('most_activities'), minDistanceM: 2000 } });
    const board = buildLeaderboard(
      c,
      [participant('a'), participant('b'), participant('c')],
      [
        run('a', '2026-12-02T07:00:00Z', 3000),
        run('a', '2026-12-02T18:00:00Z', 3000),
        run('a', '2026-12-04T07:00:00Z', 3000),
        run('b', '2026-12-02T07:00:00Z', 5000),
        run('b', '2026-12-03T07:00:00Z', 5000),
        run('b', '2026-12-04T07:00:00Z', 5000),
        run('c', '2026-12-02T07:00:00Z', 3000),
        run('c', '2026-12-03T07:00:00Z', 1500), // under the minimum, doesn't count
      ],
    );
    expect(board.map((s) => [s.userId, s.value, s.rank])).toEqual([
      ['b', 3, 1],
      ['a', 3, 2],
      ['c', 1, 3],
    ]);
    expect(board[2].gapToAbove).toBe(2);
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

  it('waits for the Start button, and a race with no time limit stays live', () => {
    const waiting = challenge('most_distance', { startsAt: undefined, endsAt: undefined, graceEndsAt: undefined });
    expect(challengeStatus(waiting)).toBe('not_started');
    expect(timeLeftLabel(waiting)).toBe('Not started yet');
    const open = challenge('race_to', { duration: null, endsAt: undefined, graceEndsAt: undefined });
    expect(challengeStatus(open, new Date('2030-01-01T00:00:00Z'))).toBe('live');
    expect(timeLeftLabel(open, new Date('2030-01-01T00:00:00Z'))).toBe('No time limit');
    expect(canJoin(open, new Date('2030-01-01T00:00:00Z'))).toBe(true);
  });

  it('works out the window from the start option', () => {
    const now = new Date('2026-12-07T10:00:00Z');
    const week = { unit: 'days', count: 7 } as const;
    expect(initialWindow('now', week, now)).toEqual({
      startsAt: '2026-12-07T10:00:00.000Z',
      endsAt: '2026-12-14T10:00:00.000Z',
      graceEndsAt: '2026-12-15T10:00:00.000Z',
    });
    expect(initialWindow('manual', week, now)).toEqual({});
    expect(initialWindow('scheduled', week, now, '2026-12-10T07:00:00Z').startsAt).toBe('2026-12-10T07:00:00.000Z');
    expect(() => initialWindow('scheduled', week, now, '2026-12-01T07:00:00Z')).toThrow();
    expect(initialWindow('now', null, now)).toEqual({ startsAt: '2026-12-07T10:00:00.000Z' });
  });

  it('one month is a calendar month', () => {
    expect(endFor('2026-01-31T09:00:00Z', { unit: 'months', count: 1 })).toBe('2026-03-03T09:00:00.000Z');
    expect(endFor('2026-12-07T09:00:00Z', { unit: 'months', count: 1 })).toBe('2027-01-07T09:00:00.000Z');
    expect(endFor('2026-12-07T09:00:00Z', null)).toBeUndefined();
  });

  it('parses a custom duration in hours or days', () => {
    expect(parseCustomDuration('48', 'hours')).toEqual({ unit: 'hours', count: 48 });
    expect(parseCustomDuration(' 21 ', 'days')).toEqual({ unit: 'days', count: 21 });
    expect(typeof parseCustomDuration('0', 'days')).toBe('string');
    expect(typeof parseCustomDuration('1.5', 'days')).toBe('string');
    expect(typeof parseCustomDuration('', 'hours')).toBe('string');
    expect(typeof parseCustomDuration('366', 'days')).toBe('string');
    expect(endFor('2026-12-07T09:00:00Z', { unit: 'hours', count: 36 })).toBe('2026-12-08T21:00:00.000Z');
    expect(durationLabel({ unit: 'hours', count: 36 })).toBe('36 hours');
  });

  it('counts down to the start, then the end, and can start a scheduled challenge early', () => {
    const c = challenge('most_distance');
    expect(countdownTarget(c, new Date('2026-11-30T00:00:00Z'))).toEqual({ label: 'Starts in', at: START });
    expect(canStartNow(c, new Date('2026-11-30T00:00:00Z'))).toBe(true);
    expect(countdownTarget(c, new Date('2026-12-02T00:00:00Z'))).toEqual({ label: 'Ends in', at: END });
    expect(canStartNow(c, new Date('2026-12-02T00:00:00Z'))).toBe(false);
    expect(countdownTarget(c, new Date('2026-12-08T01:00:00Z'))).toBeNull();
    expect(countdownParts(((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000)).toEqual({
      days: 2,
      hours: 3,
      minutes: 4,
      seconds: 5,
    });
    expect(countdownParts(-5000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  });

  it('rematch keeps the duration', () => {
    const w = rematchWindow(challenge('most_distance'), new Date('2026-12-10T00:00:00Z'));
    expect(w.endsAt).toBe('2026-12-17T00:00:00.000Z');
    expect(w.graceEndsAt).toBe('2026-12-18T00:00:00.000Z');
  });
});
