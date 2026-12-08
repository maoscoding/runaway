import { Alert, Pressable, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Avatar, Card, Empty, ErrorText, Loading, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAppData, usePullToRefresh, useQuery } from '@/data';
import { useTheme } from '@/hooks/use-theme';

/** People you've blocked, with Unblock. Opened from Profile. */
export default function Blocked() {
  const { repo, invalidate } = useAppData();
  const theme = useTheme();
  const { data, error, loading } = useQuery((r) => r.listBlocked());
  const refresh = usePullToRefresh(loading);
  if (loading && !data) return <Loading />;

  const unblock = (userId: string, name: string) =>
    Alert.alert(
      `Unblock ${name}?`,
      "You'll be able to see each other again. You won't be friends until one of you adds the other.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unblock',
          onPress: async () => {
            await repo.unblock(userId);
            invalidate();
          },
        },
      ],
    );

  return (
    <Screen refresh={refresh}>
      <ErrorText error={error} />
      {data?.length === 0 ? (
        <Empty title="Nobody blocked" body="People you block from their info page show up here." />
      ) : (
        <Card style={{ gap: Spacing.three }}>
          {(data ?? []).map((b) => (
            <View key={b.userId} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
              <Avatar name={b.displayName} size={36} />
              <ThemedText style={{ flex: 1 }} numberOfLines={1}>
                {b.displayName}
              </ThemedText>
              <Pressable onPress={() => unblock(b.userId, b.displayName)} hitSlop={8} accessibilityRole="button">
                <ThemedText type="smallBold" style={{ color: theme.tint }}>
                  Unblock
                </ThemedText>
              </Pressable>
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}
