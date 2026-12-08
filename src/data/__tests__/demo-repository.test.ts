import { describe, expect, it } from 'vitest';

import { challengeStatus } from '@/domain/challenge';
import type { Participant } from '@/domain/types';

import { DemoRepository } from '../demo-repository';

describe('demo mode', () => {
  it('creates challenges with each start option', async () => {
    const repo = new DemoRepository();
    const base = {
      title: 'Test',
      format: 'most_distance' as const,
      rules: { activityTypes: ['run' as const], minDistanceM: 0, requireStravaLink: false },
      duration: { unit: 'days' as const, count: 7 },
      timeZone: 'UTC',
    };
    const now = await repo.createChallenge({ ...base, startMode: 'now' });
    expect(challengeStatus(now)).toBe('live');

    const later = await repo.createChallenge({ ...base, startMode: 'manual' });
    expect(challengeStatus(later)).toBe('not_started');
    const started = await repo.startChallenge(later.id);
    expect(challengeStatus(started)).toBe('live');
    await expect(repo.startChallenge(later.id)).rejects.toThrow();

    const at = new Date(Date.now() + 3600_000).toISOString();
    const scheduled = await repo.createChallenge({ ...base, startMode: 'scheduled', startsAt: at });
    expect(challengeStatus(scheduled)).toBe('scheduled');
    const early = await repo.startChallenge(scheduled.id);
    expect(challengeStatus(early)).toBe('live');
    expect(Date.parse(early.startsAt!)).toBeLessThanOrEqual(Date.now());
  });

  it('lets the creator remove people, who then cannot rejoin', async () => {
    const repo = new DemoRepository();
    const challenge = await repo.createChallenge({
      title: 'Kick',
      format: 'most_distance',
      rules: { activityTypes: ['run'], minDistanceM: 0, requireStravaLink: false },
      duration: { unit: 'hours', count: 48 },
      startMode: 'now',
      timeZone: 'UTC',
    });
    const me = (await repo.getChallenge(challenge.id)).participants[0].userId;
    const internals = repo as unknown as { participants: Participant[]; meId: string };
    internals.participants.push({
      challengeId: challenge.id,
      userId: 'friend',
      joinedAt: challenge.createdAt,
      status: 'active',
    });
    await expect(repo.removeParticipant(challenge.id, me)).rejects.toThrow();
    await repo.removeParticipant(challenge.id, 'friend');
    const after = await repo.getChallenge(challenge.id);
    expect(after.participants.find((p) => p.userId === 'friend')?.status).toBe('removed');

    internals.meId = 'friend';
    await expect(repo.removeParticipant(challenge.id, me)).rejects.toThrow();
    await expect(repo.joinByInvite(after.inviteCode!)).rejects.toThrow('removed');
  });

  it('keeps each challenge chat to its members', async () => {
    const repo = new DemoRepository();
    const challenge = await repo.createChallenge({
      title: 'Chatty',
      format: 'most_activities',
      rules: { activityTypes: ['run'], minDistanceM: 0, requireStravaLink: false },
      duration: { unit: 'days', count: 14 },
      startMode: 'manual',
      timeZone: 'UTC',
    });
    const heard: string[] = [];
    const stop = repo.subscribeToMessages(challenge.id, (m) => heard.push(m.body));
    await repo.sendMessage(challenge.id, '  Who is in?  ');
    stop();
    await repo.sendMessage(challenge.id, 'Hello?');
    expect(heard).toEqual(['Who is in?']);
    expect((await repo.listMessages(challenge.id)).map((m) => m.body)).toEqual(['Who is in?', 'Hello?']);

    // A challenge you're not in: its chat is closed to you.
    const notMine = 'ch_not_a_member';
    await expect(repo.listMessages(notMine)).rejects.toThrow();
    await expect(repo.sendMessage(notMine, 'hi')).rejects.toThrow();
  });
});
