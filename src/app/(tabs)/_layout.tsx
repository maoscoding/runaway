import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { useQuery } from '@/data';
import { useTheme } from '@/hooks/use-theme';

type IconName = SymbolViewProps['name'];

function icon(name: IconName) {
  function TabIcon({ color }: { color: ColorValue }) {
    return <SymbolView name={name} size={24} tintColor={color as string} />;
  }
  return TabIcon;
}

/** Five bottom tabs: Home, Challenges, Log run (centre), Messages, Profile. */
export default function TabLayout() {
  const theme = useTheme();
  // Friend requests waiting for an answer show as a badge on Messages.
  const requests = useQuery((r) => r.listFriendRequests());
  const waiting = requests.data?.incoming.length ?? 0;
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: theme.tint,
        tabBarButton: ({ children, style, onPress, onLongPress, accessibilityState, accessibilityLabel, testID }) => (
          <PressableScale
            pressedScale={0.85}
            style={style}
            onPress={onPress}
            onLongPress={onLongPress}
            accessibilityRole="tab"
            accessibilityState={accessibilityState}
            accessibilityLabel={accessibilityLabel}
            testID={testID}>
            {children}
          </PressableScale>
        ),
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          headerTitle: 'Runaway',
          tabBarIcon: icon({ ios: 'house.fill', android: 'home', web: 'home' }),
        }}
      />
      <Tabs.Screen
        name="challenges"
        options={{
          title: 'Challenges',
          tabBarIcon: icon({ ios: 'trophy.fill', android: 'trophy', web: 'trophy' }),
          headerRight: () => (
            <PressableScale
              pressedScale={0.8}
              accessibilityRole="button"
              accessibilityLabel="New challenge"
              hitSlop={8}
              style={{ marginRight: 16 }}
              onPress={() => router.push('/challenge/new')}>
              <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} size={24} tintColor={theme.tint} />
            </PressableScale>
          ),
        }}
      />
      <Tabs.Screen
        name="log"
        options={{
          title: 'Log run',
          tabBarIcon: icon({ ios: 'plus.circle.fill', android: 'add_circle', web: 'add_circle' }),
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: 'Messages',
          tabBarIcon: icon({ ios: 'bubble.left.and.bubble.right.fill', android: 'chat', web: 'chat' }),
          tabBarBadge: waiting || undefined,
          tabBarBadgeStyle: { backgroundColor: theme.tint },
          headerRight: () => (
            <PressableScale
              pressedScale={0.8}
              accessibilityRole="button"
              accessibilityLabel="Add friends"
              hitSlop={8}
              style={{ marginRight: 16 }}
              onPress={() => router.push('/friends')}>
              <SymbolView
                name={{ ios: 'person.badge.plus', android: 'person_add', web: 'person_add' }}
                size={24}
                tintColor={theme.tint}
              />
            </PressableScale>
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: icon({ ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' }),
        }}
      />
    </Tabs>
  );
}
