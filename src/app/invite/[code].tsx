import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText, Loading, Screen } from '@/components/ui';
import { FORMAT_INFO } from '@/domain/challenge';
import { useAppData, useQuery } from '@/data';

/** Invite landing: people arriving by link see the challenge and join in one tap. */
export default function InviteScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { me, repo, invalidate } = useAppData();
  const { data, error, loading } = useQuery((r) => r.previewInvite(code), [code]);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading && data === undefined) return <Loading />;
  if (!data) {
    return (
      <Screen>
        <ErrorText error={error ?? 'This invite has expired or no longer exists.'} />
      </Screen>
    );
  }

  const join = async () => {
    setBusy(true);
    try {
      const challengeId = await repo.joinByInvite(code);
      invalidate();
      router.replace({ pathname: '/challenge/[id]', params: { id: challengeId } });
    } catch (e) {
      setJoinError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <ThemedText type="subtitle" style={{ fontSize: 24, lineHeight: 30 }}>
          {data.title}
        </ThemedText>
        <ThemedText themeColor="textSecondary">{FORMAT_INFO[data.format].blurb}</ThemedText>
        <ThemedText type="small">
          {data.participantCount} in ·{' '}
          {!data.startsAt
            ? 'starts when the creator presses Start'
            : data.endsAt
              ? `ends ${new Date(data.endsAt).toLocaleString()}`
              : 'no time limit'}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Fair play: log what you ran, add a link or photo if you can. It&apos;s all for fun.
        </ThemedText>
      </Card>
      <ErrorText error={joinError} />
      {me ? (
        <Button title="Join" onPress={join} loading={busy} />
      ) : (
        <Button title="Sign in to join" onPress={() => router.push('/sign-in')} />
      )}
    </Screen>
  );
}
