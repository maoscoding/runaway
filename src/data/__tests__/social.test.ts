import { describe, expect, it } from 'vitest';

import { challengeStatus } from '@/domain/challenge';
import { headToHead } from '@/domain/duel';

import { DemoRepository } from '../demo-repository';

const input = {
  title: '1v1',
  format: 'most_distance' as const,
  rules: { activityTypes: ['run' as const], minDistanceM: 0, requireStravaLink: false },
  duration: { unit: 'days' as const, count: 7 },
  startMode: 'on_accept' as const,
  timeZone: 'UTC',
};

/** Switches the demo's signed-in person. */
const actAs = (repo: DemoRepository, id: string) => ((repo as unknown as { meId: string }).meId = id);

describe('friends, messages and 1v1s (demo mode)', () => {
  it('adds friends with a case-sensitive code that can be replaced', async () => {
    const repo = new DemoRepository();
    actAs(repo, 'tom');
    const old = await repo.getMyFriendCode();
    const code = await repo.newFriendCode();
    expect(code).not.toBe(old);
    expect(code).toMatch(/^[A-Za-z0-9]{8}$/);

    actAs(repo, 'sam');
    await expect(repo.sendFriendRequestByCode(old)).rejects.toThrow('No one has that friend code');
    const swapped = code.replace(/[a-z]/, (c) => c.toUpperCase()).replace(/[A-Z]/, (c) => c.toLowerCase());
    if (swapped !== code) await expect(repo.sendFriendRequestByCode(swapped)).rejects.toThrow();
    expect(await repo.sendFriendRequestByCode(code)).toBe('sent');

    actAs(repo, 'tom');
    expect((await repo.listFriendRequests()).incoming.map((u) => u.id)).toContain('sam');
    await repo.respondToFriendRequest('sam', true);
    expect((await repo.getPerson('sam')).relation).toBe('friend');
  });

  it('lists chats newest first and only lets friends message', async () => {
    const repo = new DemoRepository();
    const list = await repo.listConversations();
    expect(list.length).toBeGreaterThan(2);
    expect([...list].sort((a, b) => b.lastAt.localeCompare(a.lastAt))).toEqual(list);
    expect(list.some((c) => c.kind === 'challenge')).toBe(true);
    await expect(repo.sendDirectMessage('tom', 'hi')).rejects.toThrow('only message friends');
    const sent = await repo.sendDirectMessage('sam', ' hello ');
    expect(sent.body).toBe('hello');
    expect((await repo.listConversations())[0].id).toBe('sam');
  });

  it('sends a 1v1 that starts on acceptance, one at a time', async () => {
    const repo = new DemoRepository();
    const duel = await repo.createDuel('sam', input);
    expect(challengeStatus(duel)).toBe('not_started');
    await expect(repo.createDuel('sam', input)).rejects.toThrow('already have a 1v1');
    await expect(repo.startChallenge(duel.id)).rejects.toThrow('accept');
    expect((await repo.listDirectMessages('sam')).at(-1)?.kind).toBe('duel_invite');

    actAs(repo, 'sam');
    await repo.respondToDuel(duel.id, true);
    const after = (await repo.getChallenge(duel.id)).challenge;
    expect(after.inviteStatus).toBe('accepted');
    expect(challengeStatus(after)).toBe('live');
    expect((await repo.listDirectMessages('me')).at(-1)).toMatchObject({ kind: 'duel_update', body: 'accepted' });

    actAs(repo, 'me');
    const score = headToHead(await repo.listDuelsWith('sam'), 'me');
    expect(score.open?.id).toBe(duel.id);
    expect([score.mine, score.theirs]).toEqual([2, 1]);
  });

  it('refuses a second open 1v1 with the same friend, either way round', async () => {
    const repo = new DemoRepository();
    // Priya has already sent you an invite in the demo.
    await expect(repo.createDuel('priya', input)).rejects.toThrow('already have a 1v1');
  });

  it('blocks: unfriends, hides them and stops messages', async () => {
    const repo = new DemoRepository();
    await repo.block('sam');
    await expect(repo.getPerson('sam')).rejects.toThrow();
    expect((await repo.listConversations()).some((c) => c.id === 'sam')).toBe(false);
    await expect(repo.sendDirectMessage('sam', 'hi')).rejects.toThrow();
    expect((await repo.listBlocked()).map((b) => b.userId)).toEqual(['sam']);
    await repo.unblock('sam');
    expect((await repo.getPerson('sam')).relation).toBe('none');
    await repo.report('sam', 'Harassment or bullying', 'test');
  });

  it('likes and unlikes messages with a double tap', async () => {
    const repo = new DemoRepository();
    let changes = 0;
    const stop = repo.subscribeToLikes(() => changes++);
    const msg = (await repo.listDirectMessages('priya'))[0];
    await repo.toggleMessageLike('direct', msg.id);
    expect((await repo.listDirectMessages('priya'))[0].likedBy).toEqual(['me']);
    await repo.toggleMessageLike('direct', msg.id);
    expect((await repo.listDirectMessages('priya'))[0].likedBy).toEqual([]);
    stop();
    expect(changes).toBe(2);
  });

  it('removes friends and cancels sent requests', async () => {
    const repo = new DemoRepository();
    await repo.removeFriend('sam');
    expect((await repo.getPerson('sam')).relation).toBe('none');
    await repo.sendFriendRequestTo('sam');
    expect((await repo.listFriendRequests()).outgoing.map((u) => u.id)).toEqual(['sam']);
    await repo.cancelFriendRequest('sam');
    expect((await repo.listFriendRequests()).outgoing).toEqual([]);
  });

  it('keeps unanswered 1v1s out of run counting, and dead ones out of Challenges', async () => {
    const repo = new DemoRepository();
    const duel = await repo.createDuel('sam', input);
    expect((await repo.listMyMemberships()).some((m) => m.challenge.id === duel.id)).toBe(false);
    expect((await repo.listMyChallenges()).some((c) => c.id === duel.id)).toBe(true);
    await repo.cancelDuel(duel.id);
    expect((await repo.listMyChallenges()).some((c) => c.id === duel.id)).toBe(false);
  });

  it('names the people who commented on a run', async () => {
    const repo = new DemoRepository();
    const run = (await repo.listFeed())[0].run;
    await repo.comment(run.id, 'Nice');
    const { commenters } = await repo.getRun(run.id);
    expect(commenters.map((u) => u.id)).toEqual(['me']);
  });
});
