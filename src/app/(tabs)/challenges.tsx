import { Link, router } from 'expo-router';
import { View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Empty, ErrorText, Loading, Screen, SectionTitle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { FORMAT_INFO, challengeStatus, timeLeftLabel } from '@/domain/challenge';
import type { Challenge } from '@/domain/types';
import { useQuery } from '@/data';

/** My challenges: active, upcoming and finished. */
export default function Challenges() {
  const { data, error, loading } = useQuery((r) => r.listMyChallenges());
  if (loading && !data) return <Loading />;

  const groups: Record<'Active' | 'Upcoming' | 'Finished', Challenge[]> = { Active: [], Upcoming: [], Finished: [] };
  for (const c of data ?? []) {
    const s = challengeStatus(c);
    if (s === 'scheduled') groups.Upcoming.push(c);
    else if (s === 'final') groups.Finished.push(c);
    else groups.Active.push(c);
  }

  return (
    <Screen>
      <Button title="New challenge" onPress={() => router.push('/challenge/new')} />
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
                  <Card>
                    <ThemedText type="smallBold" style={{ fontSize: 17 }}>
                      {c.title}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {FORMAT_INFO[c.format].name} · {timeLeftLabel(c)}
                    </ThemedText>
                    {c.stakesText ? <ThemedText type="small">Stakes: {c.stakesText}</ThemedText> : null}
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
