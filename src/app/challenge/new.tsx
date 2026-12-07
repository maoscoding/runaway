import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Chips, ErrorText, Field, Screen, SectionTitle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { ACTIVITY_LABELS, FORMAT_INFO, WINDOW_PRESETS, defaultRules } from '@/domain/challenge';
import type { ActivityType, ChallengeFormat } from '@/domain/types';
import { formatDistance, parseDistance, unitLabel } from '@/domain/units';
import { useAppData } from '@/data';
import { useTheme } from '@/hooks/use-theme';

const DAY = 24 * 3600 * 1000;
const FORMATS = Object.keys(FORMAT_INFO) as ChallengeFormat[];
const ACTIVITY_OPTIONS = (Object.keys(ACTIVITY_LABELS) as ActivityType[]).map((value) => ({
  value,
  label: ACTIVITY_LABELS[value],
}));
const WINDOW_OPTIONS = [
  ...WINDOW_PRESETS.map((p) => ({ value: p.key, label: p.label })),
  { value: 'custom', label: 'Custom' },
] as const;

/** Create a challenge: format, rules, details. Defaults make "most distance this week" three taps. */
export default function NewChallenge() {
  const { me, repo, invalidate } = useAppData();
  const theme = useTheme();
  const units = me?.units ?? 'km';

  const [format, setFormat] = useState<ChallengeFormat>('most_distance');
  const [windowKey, setWindowKey] = useState<string>('7d');
  const [customDays, setCustomDays] = useState('10');
  const [target, setTarget] = useState('100');
  const [dayMin, setDayMin] = useState('2');
  const [minRun, setMinRun] = useState('1');
  const [activities, setActivities] = useState<ActivityType[]>(defaultRules('most_distance').activityTypes);
  const [allowManual, setAllowManual] = useState(true);
  const [title, setTitle] = useState('');
  const [stakes, setStakes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const days =
    windowKey === 'custom' ? Number(customDays) : (WINDOW_PRESETS.find((p) => p.key === windowKey)?.days ?? 7);

  const toggleActivity = (a: ActivityType) =>
    setActivities((list) => (list.includes(a) ? list.filter((x) => x !== a) : [...list, a]));

  const submit = async () => {
    const targetM = parseDistance(target, units);
    const minDistanceM = parseDistance(minRun, units) ?? 0;
    const streakDayMinM = parseDistance(dayMin, units);
    if (!Number.isInteger(days) || days < 1 || days > 90) return setError('Pick a window between 1 and 90 days.');
    if (format === 'race_to' && !targetM) return setError('Set a target distance.');
    if (format === 'streak' && !streakDayMinM) return setError('Set the distance a day needs to count.');
    if (activities.length === 0) return setError('Pick at least one activity type.');

    const now = Date.now();
    const autoTitle =
      format === 'race_to'
        ? `Race to ${formatDistance(targetM ?? 0, units, 0)}`
        : `${FORMAT_INFO[format].name}: ${days} days`;
    setBusy(true);
    setError(null);
    try {
      const challenge = await repo.createChallenge({
        title: title.trim() || autoTitle,
        format,
        rules: {
          ...defaultRules(format),
          targetM: format === 'race_to' ? targetM! : undefined,
          streakDayMinM: format === 'streak' ? streakDayMinM! : undefined,
          minDistanceM,
          activityTypes: activities,
          allowManual,
        },
        startsAt: new Date(now).toISOString(),
        endsAt: new Date(now + days * DAY).toISOString(),
        timeZone: me?.timeZone ?? 'UTC',
        stakesText: stakes.trim() || undefined,
      });
      invalidate();
      router.replace({ pathname: '/challenge/[id]', params: { id: challenge.id } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <SectionTitle>Format</SectionTitle>
      {FORMATS.map((f) => (
        <PressableScale key={f} onPress={() => setFormat(f)}>
          <Card style={format === f ? { borderWidth: 2, borderColor: theme.tint } : undefined}>
            <ThemedText type="smallBold">{FORMAT_INFO[f].name}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {FORMAT_INFO[f].blurb}
            </ThemedText>
          </Card>
        </PressableScale>
      ))}

      <SectionTitle>Rules</SectionTitle>
      <Card>
        <ThemedText type="smallBold">How long</ThemedText>
        <Chips options={WINDOW_OPTIONS} value={windowKey} onChange={setWindowKey} />
        {windowKey === 'custom' ? (
          <Field label="Days" value={customDays} onChangeText={setCustomDays} keyboardType="number-pad" />
        ) : null}
        {format === 'race_to' ? (
          <Field
            label={`Target (${unitLabel(units)})`}
            value={target}
            onChangeText={setTarget}
            keyboardType="decimal-pad"
          />
        ) : null}
        {format === 'streak' ? (
          <Field
            label={`A day counts with a run of at least (${unitLabel(units)})`}
            value={dayMin}
            onChangeText={setDayMin}
            keyboardType="decimal-pad"
          />
        ) : null}
        <Field
          label={`Minimum run (${unitLabel(units)})`}
          value={minRun}
          onChangeText={setMinRun}
          keyboardType="decimal-pad"
          hint="Shorter runs don't count."
        />
        <ThemedText type="smallBold">What counts</ThemedText>
        <Chips options={ACTIVITY_OPTIONS} value={activities} onChange={toggleActivity} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, paddingRight: Spacing.two }}>
            <ThemedText type="smallBold">Allow manually logged runs</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Runs on trust, with optional link or photo as proof. Turn off for strict groups.
            </ThemedText>
          </View>
          <Switch value={allowManual} onValueChange={setAllowManual} />
        </View>
      </Card>

      <SectionTitle>Details</SectionTitle>
      <Card>
        <Field
          label="Name (optional)"
          value={title}
          onChangeText={setTitle}
          placeholder="Tuesday Club showdown"
          maxLength={80}
        />
        <Field
          label="Stakes (optional)"
          value={stakes}
          onChangeText={setStakes}
          placeholder="Loser buys coffee"
          maxLength={140}
        />
      </Card>

      <ErrorText error={error} />
      <Button title="Create and invite" onPress={submit} loading={busy} />
    </Screen>
  );
}
