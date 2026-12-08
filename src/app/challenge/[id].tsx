import * as Linking from 'expo-linking';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Share, View } from 'react-native';

import { Countdown } from '@/components/countdown';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Card, ErrorText, Loading, ProgressBar, Screen, SectionTitle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import {
  FORMAT_INFO,
  canStartNow,
  challengeStatus,
  countdownTarget,
  durationLabel,
  formatChallengeTime,
  formatEndsAt,
  timeLeftLabel,
} from '@/domain/challenge';
import { buildLeaderboard } from '@/domain/scoring';
import type { Standing, Units } from '@/domain/types';
import { formatDistance } from '@/domain/units';
import { useAppData, useQuery } from '@/data';

const PODIUM = ['🥇', '🥈', '🥉'];

/** Challenge home: live leaderboard, then results and Rematch once it ends. */
export default function ChallengeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, repo, invalidate } = useAppData();
  const { data, error, loading } = useQuery((r) => r.getChallenge(id), [id]);
  const [starting, setStarting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (loading && !data) return <Loading />;
  if (!data)
    return (
      <Screen>
        <ErrorText error={error ?? 'Challenge not found'} />
      </Screen>
    );

  const { challenge, participants, users, runs, entries, inviteCode } = data;
  const units = me?.units ?? 'km';
  const status = challengeStatus(challenge);
  const board = buildLeaderboard(challenge, participants, runs, entries);
  const nameOf = (uid: string) => (uid === me?.id ? 'You' : (users.find((u) => u.id === uid)?.displayName ?? 'Runner'));
  const finished = status === 'provisional' || status === 'final';
  const isCreator = challenge.creatorId === me?.id;
  const isMember = participants.some((p) => p.userId === me?.id && p.status === 'active');
  const endsLabel = formatEndsAt(challenge);
  const countdown = countdownTarget(challenge);

  const start = async () => {
    setStarting(true);
    setActionError(null);
    try {
      await repo.startChallenge(challenge.id);
      invalidate();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const confirmRemove = (userId: string) => {
    const name = nameOf(userId);
    Alert.alert(`Remove ${name}?`, `${name} will leave the leaderboard and can't rejoin with the invite.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setActionError(null);
          try {
            await repo.removeParticipant(challenge.id, userId);
            invalidate();
          } catch (e) {
            setActionError((e as Error).message);
          }
        },
      },
    ]);
  };

  const invite = async () => {
    if (!inviteCode) return;
    const url = Linking.createURL(`/invite/${inviteCode}`);
    // The code is there too: links don't always open Expo Go, but "Join with a code" always works.
    await Share.share({
      message: `Join "${challenge.title}" on Runaway: ${url}\n\nOr open Runaway, go to Challenges, tap "Join with a code" and type ${inviteCode}`,
    });
  };

  const rematch = async () => {
    const next = await repo.rematch(challenge.id);
    invalidate();
    router.replace({ pathname: '/challenge/[id]', params: { id: next.id } });
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: challenge.title }} />
      <Card>
        <ThemedText type="smallBold" style={{ fontSize: 20, lineHeight: 26 }}>
          {challenge.title}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {FORMAT_INFO[challenge.format].name}
          {challenge.format === 'race_to' && challenge.rules.targetM
            ? ` · ${formatDistance(challenge.rules.targetM, units, 0)}`
            : ''}
          {' · '}
          {timeLeftLabel(challenge)}
        </ThemedText>
        {challenge.description ? <ThemedText type="small">{challenge.description}</ThemedText> : null}
        <ThemedText type="small" themeColor="textSecondary">
          {status === 'not_started'
            ? `${durationLabel(challenge.duration)} once it starts. ${
                isCreator
                  ? 'Press Start when everyone is in.'
                  : `Waiting for ${nameOf(challenge.creatorId)} to start it.`
              }`
            : status === 'scheduled'
              ? `Starts ${formatChallengeTime(challenge, challenge.startsAt!)}${endsLabel ? ` · ends ${endsLabel}` : ''}`
              : endsLabel
                ? `Ends ${endsLabel}`
                : 'No time limit: first to the distance wins.'}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Runs of {formatDistance(challenge.rules.minDistanceM, units, 1)} or more count
          {challenge.rules.requireStravaLink ? ', with a Strava activity link attached.' : '.'}
        </ThemedText>
        {status === 'provisional' ? (
          <ThemedText type="small" themeColor="textSecondary">
            Late runs can still sync for 24 hours, so this result is provisional.
          </ThemedText>
        ) : null}
      </Card>

      {countdown ? (
        <Card>
          <Countdown label={countdown.label} at={countdown.at} onDone={invalidate} />
        </Card>
      ) : null}

      {isCreator && canStartNow(challenge) ? (
        <Button
          title={status === 'scheduled' ? 'Start now' : 'Start challenge'}
          onPress={status === 'scheduled' ? () => confirmStartEarly(start) : start}
          loading={starting}
        />
      ) : null}
      <ErrorText error={actionError} />

      <SectionTitle>{finished ? 'Results' : status === 'live' ? 'Leaderboard' : 'Who’s in'}</SectionTitle>
      <Card style={{ gap: Spacing.three }}>
        {board.map((s) => (
          <StandingRow
            key={s.userId}
            standing={s}
            name={nameOf(s.userId)}
            isCreator={s.userId === challenge.creatorId}
            onRemove={
              isCreator && s.userId !== challenge.creatorId && !finished ? () => confirmRemove(s.userId) : undefined
            }
            units={units}
            format={challenge.format}
            targetM={challenge.rules.targetM}
            finished={finished}
            showRank={status !== 'not_started' && status !== 'scheduled'}
          />
        ))}
      </Card>

      {isMember || isCreator ? (
        <Button
          title="Group chat"
          variant="secondary"
          onPress={() => router.push({ pathname: '/challenge/chat/[id]', params: { id: challenge.id } })}
        />
      ) : null}
      {!finished && inviteCode ? <Button title="Invite friends" variant="secondary" onPress={invite} /> : null}
      {finished ? <Button title="Rematch" onPress={rematch} /> : null}
      {!finished ? <Button title="Log a run" onPress={() => router.push('/log')} /> : null}
    </Screen>
  );
}

function confirmStartEarly(start: () => void) {
  Alert.alert('Start now?', 'The challenge starts right away instead of at the scheduled time.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Start now', onPress: start },
  ]);
}

function StandingRow({
  standing: s,
  name,
  isCreator,
  onRemove,
  units,
  format,
  targetM,
  finished,
  showRank,
}: {
  standing: Standing;
  name: string;
  /** Made the challenge: shows a crown by their name. */
  isCreator: boolean;
  /** Set for the challenge's creator looking at someone else's row. */
  onRemove?: () => void;
  units: Units;
  format: string;
  targetM?: number;
  finished: boolean;
  showRank: boolean;
}) {
  const score =
    format === 'most_activities' ? `${s.value} ${s.value === 1 ? 'run' : 'runs'}` : formatDistance(s.value, units, 1);
  const gap =
    s.gapToAbove && s.rank > 1
      ? format === 'most_activities'
        ? `${s.gapToAbove} behind`
        : `${formatDistance(s.gapToAbove, units, 1)} behind`
      : undefined;
  return (
    <View style={{ gap: Spacing.one }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <ThemedText type="smallBold" style={{ width: 28 }}>
          {!showRank ? '' : finished && s.rank <= 3 ? PODIUM[s.rank - 1] : `${s.rank}.`}
        </ThemedText>
        <Avatar name={name} size={28} />
        <ThemedText style={{ flex: 1 }} numberOfLines={1}>
          {name}
          {isCreator ? <ThemedText accessibilityLabel="made this challenge"> 👑</ThemedText> : null}
        </ThemedText>
        <View style={{ alignItems: 'flex-end' }}>
          <ThemedText type="smallBold">{score}</ThemedText>
          {gap ? (
            <ThemedText type="small" themeColor="textSecondary">
              {gap}
            </ThemedText>
          ) : null}
          {s.finishedAt && format === 'race_to' ? (
            <ThemedText type="small" themeColor="success">
              Finished
            </ThemedText>
          ) : null}
        </View>
        {onRemove ? (
          <Pressable
            onPress={onRemove}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${name}`}
            style={{ paddingLeft: Spacing.one }}>
            <ThemedText type="small" themeColor="danger">
              Remove
            </ThemedText>
          </Pressable>
        ) : null}
      </View>
      {format === 'race_to' && targetM ? <ProgressBar fraction={s.totalDistanceM / targetM} /> : null}
    </View>
  );
}
