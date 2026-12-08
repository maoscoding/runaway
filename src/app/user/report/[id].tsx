import { Stack, router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText, Field, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { REPORT_REASONS, type ReportReason } from '@/domain/types';
import { useAppData, useQuery } from '@/data';
import { useTheme } from '@/hooks/use-theme';

/** Report a profile: pick a reason, add anything else, send. Then offer to block them too. */
export default function Report() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { repo, invalidate } = useAppData();
  const theme = useTheme();
  const person = useQuery((r) => r.getPerson(id), [id]);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = person.data?.user.displayName ?? 'this person';

  const submit = async () => {
    if (!reason) return;
    setBusy(true);
    setError(null);
    try {
      await repo.report(id, reason, details);
      Alert.alert('Thanks for telling us', `Your report about ${name} has been sent. They won't know it was you.`, [
        { text: 'Done', onPress: () => router.back() },
        {
          text: `Block ${name}`,
          style: 'destructive',
          onPress: async () => {
            await repo.block(id).catch(() => undefined);
            invalidate();
            router.dismissTo('/messages');
          },
        },
      ]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!reason) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Report' }} />
        <ThemedText type="smallBold" style={{ fontSize: 26, lineHeight: 32 }}>
          Why are you reporting this profile?
        </ThemedText>
        <View>
          {REPORT_REASONS.map((r) => (
            <PressableScale
              key={r}
              onPress={() => setReason(r)}
              accessibilityRole="button"
              style={[styles.row, { borderBottomColor: theme.border }]}>
              <ThemedText style={{ flex: 1 }}>{r}</ThemedText>
              <SymbolView
                name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                size={16}
                tintColor={theme.textSecondary}
              />
            </PressableScale>
          ))}
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Report' }} />
      <Card>
        <ThemedText type="small" themeColor="textSecondary">
          Reporting {name} for
        </ThemedText>
        <ThemedText type="smallBold">{reason}</ThemedText>
        <Field
          label="Anything else we should know? (optional)"
          value={details}
          onChangeText={setDetails}
          multiline
          maxLength={1000}
          placeholder="What happened, and where?"
        />
      </Card>
      <ErrorText error={error} />
      <Button title="Send report" onPress={submit} loading={busy} />
      <Button title="Pick a different reason" variant="secondary" onPress={() => setReason(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
});
