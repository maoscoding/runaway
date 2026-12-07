import { useState } from 'react';
import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText, Field, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAppData } from '@/data';

/**
 * Email sign-in with a one-time code: enter your email, then type the code we email you.
 * A code works the same in Expo Go, EAS Update and store builds, with no redirect links.
 * Sign in with Apple and Google are in the MVP plan and slot in here later.
 */
export default function SignIn() {
  const { repo, refreshMe } = useAppData();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () =>
    run(async () => {
      await repo.signInWithEmail(email.trim());
      if (repo.kind === 'demo') await refreshMe();
      else setSent(true);
    });

  const verify = () =>
    run(async () => {
      await repo.verifyEmailCode(email.trim(), code.trim());
      await refreshMe();
    });

  const digits = code.replace(/\D/g, '');

  return (
    <Screen>
      <View style={{ marginTop: Spacing.six, gap: Spacing.two }}>
        <ThemedText type="title" themeColor="tint">
          Runaway
        </ThemedText>
        <ThemedText type="default" themeColor="textSecondary">
          Running challenges with your friends. Log your runs, climb the board, demand a rematch.
        </ThemedText>
      </View>
      <Card>
        {sent ? (
          <>
            <ThemedText>We emailed a sign-in code to {email.trim()}. Type it here.</ThemedText>
            <Field
              label="Code"
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={10}
              placeholder="123456"
              autoFocus
            />
            <ErrorText error={error} />
            <Button title="Sign in" onPress={verify} loading={busy} disabled={digits.length < 6} />
            <Button
              title="Use a different email"
              variant="secondary"
              onPress={() => {
                setSent(false);
                setCode('');
                setError(null);
              }}
            />
          </>
        ) : (
          <>
            <Field
              label="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              placeholder="you@example.com"
            />
            <ErrorText error={error} />
            <Button
              title={repo.kind === 'demo' ? 'Continue in demo mode' : 'Email me a sign-in code'}
              onPress={sendCode}
              loading={busy}
              disabled={repo.kind !== 'demo' && !email.includes('@')}
            />
          </>
        )}
      </Card>
    </Screen>
  );
}
