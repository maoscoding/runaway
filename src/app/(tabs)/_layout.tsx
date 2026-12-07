import { router } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { ColorValue } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { useTheme } from '@/hooks/use-theme';

type IconName = SymbolViewProps['name'];

function icon(name: IconName) {
  function TabIcon({ color }: { color: ColorValue }) {
    return <SymbolView name={name} size={24} tintColor={color as string} />;
  }
  return TabIcon;
}

/** Four bottom tabs from the concept doc: Home, Challenges, Log run (centre), Profile. */
export default function TabLayout() {
  const theme = useTheme();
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
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: icon({ ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' }),
        }}
      />
    </Tabs>
  );
}
