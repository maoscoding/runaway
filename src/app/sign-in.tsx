import { useState } from 'react';
import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText, Field, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAppData } from '@/data';

type Step = 'guest' | 'email' | 'code';

/**
 * Sign-in. For testing with friends the main path is a guest account: pick a name and go
 * (Supabase anonymous sign-in, kept on this phone). Email with a one-time code is the
 * alternative; it needs email delivery set up in Supabase (see README).
 * Sign in with Apple and Google are in the MVP plan and slot in here later.
 */
export default function SignIn() {
  const { repo, refreshMe } = useAppData();
  const [step, setStep] = useState<Step>('guest');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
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

  const go = (next: Step) => {
    setStep(next);
    setError(null);
  };

  const demo = repo.kind === 'demo';
  const trimmedName = name.trim();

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
        {step === 'guest' ? (
          <>
            <Field
              label="Your name"
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
              autoComplete="name"
              maxLength={40}
              placeholder="What your friends call you"
              hint={demo ? undefined : 'Your account stays on this phone. Signing out or deleting the app loses it.'}
            />
            <ErrorText error={error} />
            <Button
              title={demo ? 'Continue in demo mode' : "Let's go"}
              onPress={() =>
                run(async () => {
                  await repo.signInAsGuest(trimmedName);
                  await refreshMe();
                })
              }
              loading={busy}
              disabled={!demo && !trimmedName}
            />
            {demo ? null : <Button title="Sign in with email instead" variant="secondary" onPress={() => go('email')} />}
          </>
        ) : step === 'email' ? (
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
              title="Email me a sign-in code"
              onPress={() =>
                run(async () => {
                  await repo.signInWithEmail(email.trim());
                  setStep('code');
                })
              }
              loading={busy}
              disabled={!email.includes('@')}
            />
            <Button title="Back" variant="secondary" onPress={() => go('guest')} />
          </>
        ) : (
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
            <Button
              title="Sign in"
              onPress={() =>
                run(async () => {
                  await repo.verifyEmailCode(email.trim(), code.trim());
                  await refreshMe();
                })
              }
              loading={busy}
              disabled={code.replace(/\D/g, '').length < 6}
            />
            <Button
              title="Use a different email"
              variant="secondary"
              onPress={() => {
                setCode('');
                go('email');
              }}
            />
          </>
        )}
      </Card>
    </Screen>
  );
}
