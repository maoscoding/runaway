import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { StartTimePicker } from '@/components/start-time-picker';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Chips, ErrorText, Field, Screen, SectionTitle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import {
  ACTIVITY_LABELS,
  DURATION_OPTIONS,
  FORMAT_INFO,
  RACE_CUTOFF_OPTIONS,
  defaultRules,
  durationLabel,
  parseCustomDuration,
} from '@/domain/challenge';
import {
  DEFAULT_SETTINGS,
  START_MODE_LABELS,
  duelState,
  isDuelOpen,
  sameSettings,
  settingsFromChallenge,
  type ChallengeSettings,
} from '@/domain/duel';
import type { ActivityType, ChallengeDuration, ChallengeFormat, StartMode } from '@/domain/types';
import { formatDistance, parseDistance, unitLabel } from '@/domain/units';
import { useAppData, useQuery } from '@/data';
import { useTheme } from '@/hooks/use-theme';

const FORMATS = Object.keys(FORMAT_INFO) as ChallengeFormat[];
const ACTIVITY_OPTIONS = (Object.keys(ACTIVITY_LABELS) as ActivityType[]).map((value) => ({
  value,
  label: ACTIVITY_LABELS[value],
}));
const CUTOFF_CHIPS = [
  ...RACE_CUTOFF_OPTIONS.map((o) => ({ value: o.key, label: o.label })),
  { value: 'custom', label: 'Custom' },
];
const DURATION_CHIPS = [
  ...DURATION_OPTIONS.map((o) => ({ value: o.key, label: o.label })),
  { value: 'custom', label: 'Custom' },
];
const CUSTOM_UNIT_CHIPS: { value: 'hours' | 'days'; label: string }[] = [
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
];
const GROUP_START_MODES: StartMode[] = ['now', 'manual', 'scheduled'];
const DUEL_START_MODES: StartMode[] = ['on_accept', 'now', 'manual', 'scheduled'];
const START_HINTS: Record<StartMode, string> = {
  now: 'The challenge starts as soon as you create it.',
  manual: 'Invite people first, then press Start on the challenge when everyone is in.',
  scheduled: 'The challenge starts on its own at this time.',
  on_accept: 'The challenge starts the moment they accept.',
};
const DUEL_START_HINTS: Partial<Record<StartMode, string>> = {
  now: 'The clock starts as soon as you send it. Their runs count once they accept.',
  manual: 'Once they accept, press Start on the challenge when you are both ready.',
  scheduled: "Starts on its own at this time. If they haven't accepted by then, the invite expires.",
};

/** Tomorrow at 07:00 local time: a sensible first suggestion for "Pick a time". */
function defaultScheduledStart(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(7, 0, 0, 0);
  return d;
}

/**
 * Create a challenge: details, format, duration, start, rules.
 * With an `opponent`, it's a 1v1 sent to that friend's chat, and "Copy last settings" can fill in
 * the settings from your last 1v1 with them.
 */
export default function NewChallenge() {
  const { opponent } = useLocalSearchParams<{ opponent?: string }>();
  const isDuel = !!opponent;
  const { me, repo, invalidate } = useAppData();
  const theme = useTheme();
  const units = me?.units ?? 'km';

  const person = useQuery((r) => (opponent ? r.getPerson(opponent) : Promise.resolve(null)), [opponent]);
  const lastDuel = person.data?.duels[0]?.challenge;
  const lastSettings = lastDuel ? settingsFromChallenge(lastDuel, units) : undefined;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [settings, setSettings] = useState<ChallengeSettings>(() =>
    isDuel ? { ...DEFAULT_SETTINGS, startMode: 'on_accept' } : DEFAULT_SETTINGS,
  );
  const [scheduledAt, setScheduledAt] = useState(defaultScheduledStart);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // "Copy last settings" starts on: fill the form in from the last 1v1 once it has loaded.
  // (Adjusting state while rendering, React's recommended alternative to an effect here.)
  const [appliedLastId, setAppliedLastId] = useState<string | undefined>();
  if (lastDuel && lastSettings && appliedLastId !== lastDuel.id) {
    setAppliedLastId(lastDuel.id);
    setSettings(lastSettings);
  }

  // On exactly when the form matches the last challenge: any change turns it off,
  // and changing things back by hand turns it on again.
  const copyOn = !!lastSettings && sameSettings(settings, lastSettings);

  const set =
    <K extends keyof ChallengeSettings>(key: K) =>
    (value: ChallengeSettings[K]) =>
      setSettings((s) => ({ ...s, [key]: value }));
  const {
    format,
    target,
    cutoffKey,
    customAmount,
    customUnit,
    durationKey,
    startMode,
    minRun,
    activities,
    requireStravaLink,
  } = settings;
  const setFormat = set('format');
  const setTarget = set('target');
  const setCutoffKey = set('cutoffKey');
  const setCustomAmount = set('customAmount');
  const setCustomUnit = set('customUnit');
  const setDurationKey = set('durationKey');
  const setStartMode = set('startMode');
  const setMinRun = set('minRun');
  const setRequireStravaLink = set('requireStravaLink');
  const startChips = (isDuel ? DUEL_START_MODES : GROUP_START_MODES).map((value) => ({
    value,
    label: START_MODE_LABELS[value],
  }));
  const opponentName = person.data?.user.displayName;

  const isRace = format === 'race_to';

  const toggleActivity = (a: ActivityType) =>
    setSettings((s) => ({
      ...s,
      activities: s.activities.includes(a) ? s.activities.filter((x) => x !== a) : [...s.activities, a],
    }));

  /** The chosen duration, or an error message. null means no time limit. */
  const key = isRace ? cutoffKey : durationKey;
  const pickDuration = (): ChallengeDuration | null | string => {
    if (key === 'custom') return parseCustomDuration(customAmount, customUnit);
    if (!isRace) return DURATION_OPTIONS.find((o) => o.key === durationKey)?.duration ?? DURATION_OPTIONS[0].duration;
    return RACE_CUTOFF_OPTIONS.find((o) => o.key === cutoffKey)?.duration ?? null;
  };
  const customFields =
    key === 'custom' ? (
      <>
        <Chips options={CUSTOM_UNIT_CHIPS} value={customUnit} onChange={setCustomUnit} />
        <Field
          label={customUnit === 'hours' ? 'Hours' : 'Days'}
          value={customAmount}
          onChangeText={setCustomAmount}
          keyboardType="number-pad"
          placeholder={customUnit === 'hours' ? '48' : '21'}
        />
      </>
    ) : null;

  const submit = async () => {
    const targetM = parseDistance(target, units);
    const minDistanceM = parseDistance(minRun, units) ?? 0;
    const duration = pickDuration();
    if (typeof duration === 'string') return setError(duration);
    if (isRace && !targetM) return setError('Set the distance to race to.');
    if (activities.length === 0) return setError('Pick at least one activity type.');
    if (startMode === 'scheduled' && scheduledAt.getTime() <= Date.now()) {
      return setError('Pick a start time in the future.');
    }

    const autoTitle = isRace
      ? `Race to ${formatDistance(targetM ?? 0, units, 0)}`
      : `${FORMAT_INFO[format].name}: ${durationLabel(duration)}`;
    setBusy(true);
    setError(null);
    try {
      const input = {
        title: title.trim() || autoTitle,
        description: description.trim() || undefined,
        format,
        rules: {
          ...defaultRules(format),
          targetM: isRace ? targetM! : undefined,
          minDistanceM,
          activityTypes: activities,
          requireStravaLink,
        },
        duration,
        startMode,
        startsAt: startMode === 'scheduled' ? scheduledAt.toISOString() : undefined,
        timeZone: me?.timeZone ?? 'UTC',
      };
      if (opponent) {
        if (person.data?.duels.some((d) => isDuelOpen(duelState(d, me?.id ?? '')))) {
          throw new Error('You already have a 1v1 with them. Finish that one first.');
        }
        await repo.createDuel(opponent, input);
        invalidate();
        // Back to your chat with them, where the invite now shows.
        router.dismissTo({ pathname: '/chat/[id]', params: { id: opponent } });
        return;
      }
      const challenge = await repo.createChallenge(input);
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
      {isDuel ? <Stack.Screen options={{ title: opponentName ? `Challenge ${opponentName}` : 'New 1v1' }} /> : null}
      {lastSettings ? (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
          <View style={{ flex: 1 }}>
            <ThemedText type="smallBold">Copy last settings</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {copyOn
                ? `Same settings as "${lastDuel!.title}". Change anything to turn this off.`
                : 'Turn on to use the settings from your last challenge with them again.'}
            </ThemedText>
          </View>
          <Switch
            value={copyOn}
            onValueChange={(on) => {
              if (on) setSettings(lastSettings);
            }}
            accessibilityLabel="Copy last settings"
          />
        </Card>
      ) : null}
      <SectionTitle>Details</SectionTitle>
      <Card>
        <Field
          label="Name"
          value={title}
          onChangeText={setTitle}
          placeholder="Tuesday Club showdown"
          maxLength={80}
          hint="Leave blank and we'll name it for you."
        />
        <Field
          label="Description (optional)"
          value={description}
          onChangeText={setDescription}
          placeholder="What's it for? Any house rules?"
          maxLength={500}
          multiline
        />
      </Card>

      <SectionTitle>Format</SectionTitle>
      {FORMATS.map((f) => (
        <PressableScale
          key={f}
          accessibilityRole="button"
          accessibilityState={{ selected: format === f }}
          onPress={() => setFormat(f)}>
          <Card style={format === f ? { borderWidth: 2, borderColor: theme.tint } : undefined}>
            <ThemedText type="smallBold">{FORMAT_INFO[f].name}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {FORMAT_INFO[f].blurb}
            </ThemedText>
          </Card>
        </PressableScale>
      ))}
      {isRace ? (
        <Card>
          <Field
            label={`Distance to race to (${unitLabel(units)})`}
            value={target}
            onChangeText={setTarget}
            keyboardType="decimal-pad"
          />
        </Card>
      ) : null}

      <SectionTitle>Duration</SectionTitle>
      <Card>
        {isRace ? (
          <>
            <ThemedText type="smallBold">Cutoff</ThemedText>
            <Chips options={CUTOFF_CHIPS} value={cutoffKey} onChange={setCutoffKey} />
            {customFields}
            <ThemedText type="small" themeColor="textSecondary">
              {cutoffKey === 'none'
                ? 'Runs until someone reaches the distance.'
                : 'If nobody reaches the distance by the cutoff, most distance wins.'}
            </ThemedText>
          </>
        ) : (
          <>
            <ThemedText type="smallBold">Duration</ThemedText>
            <Chips options={DURATION_CHIPS} value={durationKey} onChange={setDurationKey} />
            {customFields}
          </>
        )}
      </Card>

      <SectionTitle>Start</SectionTitle>
      <Card>
        <Chips options={startChips} value={startMode} onChange={setStartMode} />
        <ThemedText type="small" themeColor="textSecondary">
          {(isDuel && DUEL_START_HINTS[startMode]) || START_HINTS[startMode]}
        </ThemedText>
        {startMode === 'scheduled' ? (
          <StartTimePicker value={scheduledAt} onChange={setScheduledAt} minimumDate={new Date()} />
        ) : null}
      </Card>

      <SectionTitle>Rules</SectionTitle>
      <Card>
        <Field
          label={`Minimum run distance (${unitLabel(units)})`}
          value={minRun}
          onChangeText={setMinRun}
          keyboardType="decimal-pad"
          hint="Shorter runs don't count."
        />
        <ThemedText type="smallBold">What counts</ThemedText>
        <Chips options={ACTIVITY_OPTIONS} value={activities} onChange={toggleActivity} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, paddingRight: Spacing.two }}>
            <ThemedText type="smallBold">Require Strava link</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              A run only counts with a Strava activity link attached. The app checks that it&apos;s a Strava link; you
              and your friends check the activities yourselves.
            </ThemedText>
          </View>
          <Switch value={requireStravaLink} onValueChange={setRequireStravaLink} />
        </View>
      </Card>

      <ErrorText error={error} />
      <Button
        title={
          isDuel
            ? `Send to ${opponentName ?? 'your friend'}`
            : startMode === 'now'
              ? 'Create, start and invite'
              : 'Create and invite'
        }
        onPress={submit}
        loading={busy}
        disabled={isDuel && person.loading && !person.data}
      />
    </Screen>
  );
}
