import * as Linking from 'expo-linking';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Share, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Card, ErrorText, Loading, ProgressBar, Screen, SectionTitle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { FORMAT_INFO, challengeStatus, formatEndsAt, timeLeftLabel } from '@/domain/challenge';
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

  const invite = async () => {
    if (!inviteCode) return;
    const url = Linking.createURL(`/invite/${inviteCode}`);
    await Share.share({ message: `Join "${challenge.title}" on Runaway: ${url}`, url });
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
        <ThemedText type="small" themeColor="textSecondary">
          Ends {formatEndsAt(challenge)}
        </ThemedText>
        {challenge.stakesText ? <ThemedText type="small">Stakes: {challenge.stakesText}</ThemedText> : null}
        {status === 'provisional' ? (
          <ThemedText type="small" themeColor="textSecondary">
            Late runs can still sync for 24 hours, so this result is provisional.
          </ThemedText>
        ) : null}
      </Card>

      <SectionTitle>{finished ? 'Results' : 'Leaderboard'}</SectionTitle>
      <Card style={{ gap: Spacing.three }}>
        {board.map((s) => (
          <StandingRow
            key={s.userId}
            standing={s}
            name={nameOf(s.userId)}
            units={units}
            format={challenge.format}
            targetM={challenge.rules.targetM}
            finished={finished}
          />
        ))}
      </Card>

      {!finished && inviteCode ? <Button title="Invite friends" variant="secondary" onPress={invite} /> : null}
      {finished ? <Button title="Rematch" onPress={rematch} /> : null}
      {!finished ? <Button title="Log a run" onPress={() => router.push('/log')} /> : null}
    </Screen>
  );
}

function StandingRow({
  standing: s,
  name,
  units,
  format,
  targetM,
  finished,
}: {
  standing: Standing;
  name: string;
  units: Units;
  format: string;
  targetM?: number;
  finished: boolean;
}) {
  const score =
    format === 'streak' ? `${s.value} ${s.value === 1 ? 'day' : 'days'}` : formatDistance(s.value, units, 1);
  const gap =
    s.gapToAbove && s.rank > 1
      ? format === 'streak'
        ? `${s.gapToAbove} behind`
        : `${formatDistance(s.gapToAbove, units, 1)} behind`
      : undefined;
  return (
    <View style={{ gap: Spacing.one }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <ThemedText type="smallBold" style={{ width: 28 }}>
          {finished && s.rank <= 3 ? PODIUM[s.rank - 1] : `${s.rank}.`}
        </ThemedText>
        <Avatar name={name} size={28} />
        <ThemedText style={{ flex: 1 }}>{name}</ThemedText>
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
      </View>
      {format === 'race_to' && targetM ? <ProgressBar fraction={s.totalDistanceM / targetM} /> : null}
    </View>
  );
}
