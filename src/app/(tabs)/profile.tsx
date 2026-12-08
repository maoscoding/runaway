import { Link, router } from 'expo-router';
import { Alert, View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Avatar, Button, Card, Chips, Loading, Screen, SectionTitle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { TRUST_LABELS } from '@/domain/trust';
import type { Units } from '@/domain/types';
import { formatDistance } from '@/domain/units';
import { useAppData, useQuery } from '@/data';
import { activitySources } from '@/integrations';

const UNIT_OPTIONS = [
  { value: 'km', label: 'Kilometres / metres' },
  { value: 'mi', label: 'Miles / feet' },
] as const;

export default function Profile() {
  const { me, repo, refreshMe } = useAppData();
  const { data: runs } = useQuery((r) => r.listMyRuns());
  const { data: requests } = useQuery((r) => r.listFriendRequests());
  const { data: blocked } = useQuery((r) => r.listBlocked());
  const received = requests?.incoming.length ?? 0;
  const sent = requests?.outgoing.length ?? 0;
  if (!me) return <Loading />;

  const total = (runs ?? []).reduce((s, r) => s + r.distanceM, 0);

  const setUnits = async (units: Units) => {
    await repo.updateMe({ units });
    await refreshMe();
  };

  return (
    <Screen>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
        <Avatar name={me.displayName} size={56} />
        <View>
          <ThemedText type="subtitle" style={{ fontSize: 24, lineHeight: 30 }}>
            {me.displayName}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {runs?.length ?? 0} {runs?.length === 1 ? 'run' : 'runs'} · {formatDistance(total, me.units, 1)} logged
          </ThemedText>
        </View>
      </Card>

      <SectionTitle>Recent runs</SectionTitle>
      <Card>
        {(runs ?? []).slice(0, 5).map((r) => (
          <Link key={r.id} href={{ pathname: '/run/[id]', params: { id: r.id } }} asChild>
            <PressableScale style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <ThemedText>{new Date(r.startTime).toLocaleDateString()}</ThemedText>
              <ThemedText>
                {formatDistance(r.distanceM, me.units)} {TRUST_LABELS[r.trustLevel].badge}
              </ThemedText>
            </PressableScale>
          </Link>
        ))}
        {runs?.length === 0 ? <ThemedText themeColor="textSecondary">No runs logged yet.</ThemedText> : null}
      </Card>

      <SectionTitle>Friends</SectionTitle>
      <Card style={{ gap: 0, paddingVertical: Spacing.one }}>
        <ProfileRow
          title="Friend requests"
          detail={received || sent ? `${received} received · ${sent} sent` : 'None waiting'}
          onPress={() => router.push('/friends')}
        />
        <ProfileRow
          title="Blocked"
          detail={blocked?.length ? `${blocked.length} ${blocked.length === 1 ? 'person' : 'people'}` : 'Nobody'}
          onPress={() => router.push('/blocked')}
        />
      </Card>

      <SectionTitle>Units</SectionTitle>
      <Card>
        <Chips options={UNIT_OPTIONS} value={me.units} onChange={setUnits} />
      </Card>

      <SectionTitle>Connections (optional)</SectionTitle>
      <Card style={{ gap: Spacing.three }}>
        <ThemedText type="small" themeColor="textSecondary">
          Logging runs by hand always works. Syncing is an extra for people who want runs to arrive on their own.
        </ThemedText>
        {activitySources.map((s) => (
          <View key={s.id} style={{ gap: Spacing.one }}>
            <ThemedText type="smallBold">{s.name}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {s.description}
            </ThemedText>
            <Button
              title={!s.supported ? 'iPhone only' : s.status === 'ready' ? 'Connect' : 'Coming soon'}
              variant="secondary"
              disabled={!s.supported || s.status !== 'ready'}
              onPress={() => s.connect().catch((e: Error) => Alert.alert(s.name, e.message))}
            />
          </View>
        ))}
        <ThemedText type="small" themeColor="textSecondary">
          Strava: paste an activity link when you log a run. Runaway doesn&apos;t connect to Strava directly.
        </ThemedText>
      </Card>

      <Button
        title="Sign out"
        variant="secondary"
        onPress={async () => {
          await repo.signOut();
          await refreshMe();
        }}
      />
    </Screen>
  );
}

function ProfileRow({ title, detail, onPress }: { title: string; detail: string; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: Spacing.two + 2 }}>
      <ThemedText style={{ flex: 1 }}>{title}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {detail} ›
      </ThemedText>
    </PressableScale>
  );
}
