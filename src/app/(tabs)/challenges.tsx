import { Link, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Empty, ErrorText, Field, Loading, Screen, SectionTitle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { FORMAT_INFO, challengeStatus, timeLeftLabel } from '@/domain/challenge';
import { duelInviteState } from '@/domain/duel';
import { buildLeaderboard } from '@/domain/scoring';
import type { Challenge } from '@/domain/types';
import { useAppData, usePullToRefresh, useQuery } from '@/data';

/** Medal colours for the rank badge: gold, silver, bronze. */
const MEDAL = ['#E6B422', '#C8CDD3', '#CD7F32'];

/** My challenges: active, upcoming and finished. */
export default function Challenges() {
  const { me } = useAppData();
  const { data, error, loading } = useQuery((r) => r.listMyChallenges());
  const refresh = usePullToRefresh(loading);
  // Your place in each started challenge, e.g. "#2/30".
  const ids = (data ?? []).filter((c) => c.startsAt && challengeStatus(c) !== 'scheduled').map((c) => c.id);
  const { data: ranks } = useQuery(
    async (r) => {
      const out = new Map<string, { rank: number; of: number }>();
      await Promise.all(
        ids.map(async (id) => {
          const d = await r.getChallenge(id);
          const board = buildLeaderboard(d.challenge, d.participants, d.runs, d.entries);
          const mine = board.find((s) => s.userId === me?.id);
          if (mine) out.set(id, { rank: mine.rank, of: board.length });
        }),
      );
      return out;
    },
    [ids.join(','), me?.id],
  );
  if (loading && !data) return <Loading />;

  const groups: Record<'Active' | 'Upcoming' | 'Finished', Challenge[]> = { Active: [], Upcoming: [], Finished: [] };
  for (const c of data ?? []) {
    const s = challengeStatus(c);
    if (s === 'scheduled' || s === 'not_started') groups.Upcoming.push(c);
    else if (s === 'final') groups.Finished.push(c);
    else groups.Active.push(c);
  }

  return (
    <Screen refresh={refresh}>
      <Button title="New challenge" onPress={() => router.push('/challenge/new')} />
      <JoinWithCode />
      <ErrorText error={error} />
      {data?.length === 0 ? (
        <Empty title="No challenges yet" body="Create one and send the link to your friends." />
      ) : null}
      {(Object.keys(groups) as (keyof typeof groups)[]).map((key) =>
        groups[key].length ? (
          <View key={key} style={{ gap: Spacing.two }}>
            <SectionTitle>{key}</SectionTitle>
            {groups[key].map((c) => (
              <Link key={c.id} href={{ pathname: '/challenge/[id]', params: { id: c.id } }} asChild>
                <PressableScale>
                  <Card style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
                    <View style={{ flex: 1, gap: Spacing.two }}>
                      <ThemedText type="smallBold" style={{ fontSize: 17 }}>
                        {c.title}
                      </ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {c.kind === 'duel' ? '1v1 · ' : ''}
                        {FORMAT_INFO[c.format].name} ·{' '}
                        {duelInviteState(c) === 'pending' ? 'Waiting for them to accept' : timeLeftLabel(c)}
                      </ThemedText>
                    </View>
                    <RankBadge rank={ranks?.get(c.id)} />
                  </Card>
                </PressableScale>
              </Link>
            ))}
          </View>
        ) : null,
      )}
    </Screen>
  );
}

/** "#2/30" on the right of a card: a gold, silver or bronze pill for the top three. */
function RankBadge({ rank }: { rank?: { rank: number; of: number } }) {
  if (!rank) return null;
  const medal = MEDAL[rank.rank - 1];
  const label = `#${rank.rank}/${rank.of}`;
  const a11y = `You are number ${rank.rank} of ${rank.of}`;
  if (!medal) {
    return (
      <ThemedText type="smallBold" themeColor="textSecondary" style={{ fontSize: 17 }} accessibilityLabel={a11y}>
        {label}
      </ThemedText>
    );
  }
  return (
    <View
      accessibilityLabel={a11y}
      style={{ backgroundColor: medal, borderRadius: 999, paddingHorizontal: Spacing.two + 2, paddingVertical: 4 }}>
      <ThemedText type="smallBold" style={{ fontSize: 17, color: '#1A1A1A' }}>
        {label}
      </ThemedText>
    </View>
  );
}

/** Type the code from a friend's invite; opens the same invite screen as the link. */
function JoinWithCode() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const trimmed = code.trim().toLowerCase();
  if (!open) return <Button title="Join with a code" variant="secondary" onPress={() => setOpen(true)} />;
  return (
    <Card>
      <Field
        label="Invite code"
        value={code}
        onChangeText={setCode}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="e.g. 3f9a1c0b7e2d"
        autoFocus
      />
      <Button
        title="Find challenge"
        disabled={!trimmed}
        onPress={() => {
          router.push({ pathname: '/invite/[code]', params: { code: trimmed } });
          setOpen(false);
          setCode('');
        }}
      />
    </Card>
  );
}
