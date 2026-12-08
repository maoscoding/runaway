import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { FORMAT_INFO, durationLabel } from '@/domain/challenge';
import { START_MODE_LABELS, challengeDetailLines, duelInviteState, duelState, type DuelData } from '@/domain/duel';
import { formatDistance } from '@/domain/units';
import { useAppData } from '@/data';
import { useTheme } from '@/hooks/use-theme';

const RESULT_TEXT = { won: 'You won 🏆', lost: 'They won', draw: 'Draw' } as const;

/** A 1v1 invite in a one-to-one chat: details, ⓘ for everything, and Accept / Decline for the person it was sent to. */
export function DuelCard({ duel, otherName }: { duel?: DuelData; otherName: string }) {
  const { me, repo, invalidate } = useAppData();
  const theme = useTheme();
  const [busy, setBusy] = useState<'accept' | 'decline' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const units = me?.units ?? 'km';

  if (!duel) {
    return (
      <Card>
        <ThemedText type="small" themeColor="textSecondary">
          1v1 challenge (no longer available)
        </ThemedText>
      </Card>
    );
  }
  const { challenge } = duel;
  const mine = challenge.creatorId === me?.id;
  const invite = duelInviteState(challenge);
  const state = duelState(duel, me?.id ?? '');

  const act = async (kind: 'accept' | 'decline' | 'cancel') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'cancel') await repo.cancelDuel(challenge.id);
      else await repo.respondToDuel(challenge.id, kind === 'accept');
      invalidate();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const showInfo = () => Alert.alert(challenge.title, challengeDetailLines(challenge, units).join('\n'));

  const summary = [
    FORMAT_INFO[challenge.format].name +
      (challenge.format === 'race_to' && challenge.rules.targetM
        ? ` ${formatDistance(challenge.rules.targetM, units, 0)}`
        : ''),
    durationLabel(challenge.duration),
    challenge.startMode ? START_MODE_LABELS[challenge.startMode] : undefined,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card style={[styles.card, { borderColor: theme.tint }, mine ? styles.mine : styles.theirs]}>
      <View style={styles.header}>
        <View style={{ flex: 1, gap: 2 }}>
          <ThemedText type="small" themeColor="textSecondary">
            {mine ? `You challenged ${otherName}` : `${otherName} challenged you`}
          </ThemedText>
          <ThemedText type="smallBold" style={{ fontSize: 17 }}>
            ⚔️ {challenge.title}
          </ThemedText>
        </View>
        <Pressable
          onPress={showInfo}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Challenge details"
          style={[styles.info, { borderColor: theme.textSecondary }]}>
          <ThemedText type="smallBold" themeColor="textSecondary" style={{ fontSize: 13, lineHeight: 16 }}>
            i
          </ThemedText>
        </Pressable>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {summary}
      </ThemedText>

      {invite === 'pending' && !mine ? (
        <View style={styles.actions}>
          <View style={{ flex: 1 }}>
            <Button title="Accept" variant="success" onPress={() => act('accept')} loading={busy === 'accept'} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Decline" variant="primary" onPress={() => act('decline')} loading={busy === 'decline'} />
          </View>
        </View>
      ) : null}
      {invite === 'pending' && mine ? (
        <View style={styles.statusRow}>
          <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1 }}>
            Waiting for {otherName} to accept
          </ThemedText>
          <Pressable onPress={() => act('cancel')} disabled={!!busy} hitSlop={8} accessibilityRole="button">
            <ThemedText type="small" themeColor="danger">
              {busy === 'cancel' ? 'Cancelling…' : 'Cancel invite'}
            </ThemedText>
          </Pressable>
        </View>
      ) : null}
      {invite === 'expired' ? (
        <ThemedText type="small" themeColor="textSecondary">
          Expired: it wasn&apos;t accepted before the start time.
        </ThemedText>
      ) : null}
      {invite === 'declined' ? (
        <ThemedText type="small" themeColor="textSecondary">
          Declined
        </ThemedText>
      ) : null}
      {invite === 'cancelled' ? (
        <ThemedText type="small" themeColor="textSecondary">
          Cancelled
        </ThemedText>
      ) : null}
      {invite === 'accepted' ? (
        <>
          <ThemedText type="small" themeColor={state === 'won' ? 'success' : 'textSecondary'}>
            {state === 'won' || state === 'lost' || state === 'draw' ? RESULT_TEXT[state] : 'Accepted: it’s on'}
          </ThemedText>
          <Button
            title={state === 'live' ? 'Go to challenge' : 'See results'}
            variant="secondary"
            onPress={() => router.push({ pathname: '/challenge/[id]', params: { id: challenge.id } })}
          />
        </>
      ) : null}
      <ErrorText error={error} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, gap: Spacing.two, width: '88%' },
  mine: { alignSelf: 'flex-end' },
  theirs: { alignSelf: 'flex-start' },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  info: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'row', gap: Spacing.two },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
});
