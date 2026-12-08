import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { Colors } from '@/constants/theme';
import { AppDataProvider, useAppData } from '@/data';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <ThemeProvider value={{ ...base, colors: { ...base.colors, primary: colors.tint } }}>
      <AppDataProvider>
        <RootStack />
      </AppDataProvider>
    </ThemeProvider>
  );
}

function RootStack() {
  const { me, loadingMe } = useAppData();

  useEffect(() => {
    if (!loadingMe) SplashScreen.hideAsync();
  }, [loadingMe]);

  if (loadingMe) return null;

  // Solid header: screen content always starts below it, never under it.
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal', headerTransparent: false }}>
      <Stack.Protected guard={!!me}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="challenge/new" options={{ title: 'New challenge', presentation: 'modal' }} />
        <Stack.Screen name="challenge/[id]" options={{ title: 'Challenge' }} />
        <Stack.Screen name="challenge/chat/[id]" options={{ title: 'Chat' }} />
        <Stack.Screen name="run/[id]" options={{ title: 'Run' }} />
        <Stack.Screen name="chat/[id]" options={{ title: '' }} />
        <Stack.Screen name="user/[id]" options={{ title: '' }} />
        <Stack.Screen name="user/report/[id]" options={{ title: 'Report', presentation: 'modal' }} />
        <Stack.Screen name="friends" options={{ title: 'Add friends' }} />
        <Stack.Screen name="blocked" options={{ title: 'Blocked' }} />
      </Stack.Protected>
      <Stack.Protected guard={!me}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      </Stack.Protected>
      {/* Invite links work signed in or out: the screen asks people to sign in first. */}
      <Stack.Screen name="invite/[code]" options={{ title: 'Invite' }} />
    </Stack>
  );
}
