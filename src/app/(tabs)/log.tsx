import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Chips, ErrorText, Field, Screen, SectionTitle } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { ACTIVITY_LABELS, challengeStatus } from '@/domain/challenge';
import { isProofLink, isStravaActivityLink, normaliseLink } from '@/domain/links';
import { flagsFor } from '@/domain/trust';
import type { ActivityType, Mood } from '@/domain/types';
import { formatPace, parseDistance, parseDuration, unitLabel } from '@/domain/units';
import { useAppData, useQuery } from '@/data';

const MAX_PHOTOS = 6;
const DAY = 24 * 3600 * 1000;

const ACTIVITY_OPTIONS = (Object.keys(ACTIVITY_LABELS) as ActivityType[]).map((value) => ({
  value,
  label: ACTIVITY_LABELS[value],
}));
const WHEN_OPTIONS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '2days', label: '2 days ago' },
] as const;
const MOOD_OPTIONS = [
  { value: 'easy', label: 'Easy' },
  { value: 'steady', label: 'Steady' },
  { value: 'brutal', label: 'Brutal' },
  { value: 'pb', label: 'PB' },
] as const;

/** Manual entry: the primary way runs get into Runaway. */
export default function LogRun() {
  const { me, repo, invalidate } = useAppData();
  const units = me?.units ?? 'km';

  const [activityType, setActivityType] = useState<ActivityType>('run');
  const [distance, setDistance] = useState('');
  const [duration, setDuration] = useState('');
  const [when, setWhen] = useState<(typeof WHEN_OPTIONS)[number]['value']>('today');
  const [startClock, setStartClock] = useState('');
  const [mood, setMood] = useState<Mood | undefined>();
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const distanceM = parseDistance(distance, units);
  const durationS = parseDuration(duration);
  const linkUrl = link.trim() ? normaliseLink(link) : null;
  const { data: challenges } = useQuery((r) => r.listMyChallenges());
  // Challenges that only count runs with a Strava activity link.
  const needStrava = (challenges ?? []).filter(
    (c) => c.rules.requireStravaLink && ['live', 'provisional'].includes(challengeStatus(c)),
  );
  const stravaWarning =
    needStrava.length && !(linkUrl && isStravaActivityLink(linkUrl))
      ? `${needStrava.map((c) => `"${c.title}"`).join(', ')} only counts runs with a Strava activity link.`
      : null;
  // The pace check doesn't depend on when the run happened.
  const flags = distanceM && durationS ? flagsFor({ distanceM, durationS, startTime: new Date(0).toISOString() }) : [];

  const pickPhotos = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: MAX_PHOTOS - photos.length,
      quality: 0.7,
    });
    if (!result.canceled) setPhotos((p) => [...p, ...result.assets.map((a) => a.uri)].slice(0, MAX_PHOTOS));
  };

  const submit = async () => {
    if (!distanceM) return setError(`Enter a distance in ${unitLabel(units)}.`);
    if (!durationS) return setError('Enter a time like 25:30 or 1:02:05.');
    const startTime = computeStart(when, startClock, durationS);
    if (!startTime) return setError('Enter a start time like 07:30.');
    if (isInFuture(startTime)) return setError("That start time hasn't happened yet.");
    if (link.trim() && !linkUrl) return setError("That link doesn't look right.");
    setBusy(true);
    setError(null);
    try {
      const run = await repo.logRun({
        activityType,
        startTime,
        durationS,
        distanceM,
        note,
        mood,
        links: linkUrl ? [linkUrl] : [],
        photoUris: photos,
      });
      invalidate();
      setDistance('');
      setDuration('');
      setNote('');
      setLink('');
      setPhotos([]);
      setMood(undefined);
      router.push({ pathname: '/run/[id]', params: { id: run.id } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <Chips options={ACTIVITY_OPTIONS} value={activityType} onChange={setActivityType} />
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <View style={{ flex: 1 }}>
            <Field
              label={`Distance (${unitLabel(units)})`}
              value={distance}
              onChangeText={setDistance}
              keyboardType="decimal-pad"
              placeholder="5.0"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Time" value={duration} onChangeText={setDuration} placeholder="25:30" />
          </View>
        </View>
        {distanceM && durationS ? (
          <ThemedText type="small" themeColor="textSecondary">
            Pace {formatPace(distanceM, durationS, units)}
          </ThemedText>
        ) : null}
        {flags.includes('pace_too_fast') ? (
          <ThemedText type="small" themeColor="danger">
            That pace is faster than 2:50 /km, so the run will be flagged for your group. Double-check the numbers.
          </ThemedText>
        ) : null}
      </Card>

      <SectionTitle>When</SectionTitle>
      <Card>
        <Chips options={WHEN_OPTIONS} value={when} onChange={setWhen} />
        <Field
          label="Start time (optional)"
          value={startClock}
          onChangeText={setStartClock}
          placeholder="07:30"
          hint="Leave blank if you've just finished: we'll work it out from your time."
        />
      </Card>

      <SectionTitle>Make it social</SectionTitle>
      <Card>
        <Chips
          options={MOOD_OPTIONS}
          value={mood ?? ([] as Mood[])}
          onChange={(m) => setMood(m === mood ? undefined : m)}
        />
        <Field
          label="Caption"
          value={note}
          onChangeText={setNote}
          placeholder="How did it go?"
          multiline
          maxLength={500}
        />
        <Field
          label="Activity link"
          value={link}
          onChangeText={setLink}
          autoCapitalize="none"
          keyboardType="url"
          placeholder="https://www.strava.com/activities/…"
          hint={
            linkUrl && isProofLink(linkUrl)
              ? 'Counts as proof: your run gets the 📎 badge.'
              : 'Paste a Strava, Garmin or parkrun link as proof (optional).'
          }
        />
        {stravaWarning ? (
          <ThemedText type="small" themeColor="danger">
            {stravaWarning}
          </ThemedText>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
          {photos.map((uri) => (
            <PressableScale key={uri} onLongPress={() => setPhotos((p) => p.filter((x) => x !== uri))}>
              <Image source={{ uri }} style={{ width: 64, height: 64, borderRadius: 8 }} />
            </PressableScale>
          ))}
        </View>
        {photos.length < MAX_PHOTOS ? (
          <Button title={`Add photos (${photos.length}/${MAX_PHOTOS})`} variant="secondary" onPress={pickPhotos} />
        ) : null}
      </Card>

      <ErrorText error={error} />
      <Button title="Post run" onPress={submit} loading={busy} />
    </Screen>
  );
}

/** The run's start time from the day chips and optional clock time. */
function computeStart(day: (typeof WHEN_OPTIONS)[number]['value'], clock: string, durationS: number): string | null {
  const offsetDays = day === 'today' ? 0 : day === 'yesterday' ? 1 : 2;
  const base = new Date(Date.now() - offsetDays * DAY);
  if (!clock.trim()) {
    // No start time given: assume it ended now (or at this time on that day).
    return new Date(base.getTime() - durationS * 1000).toISOString();
  }
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(clock.trim());
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  base.setHours(Number(match[1]), Number(match[2]), 0, 0);
  return base.toISOString();
}

function isInFuture(iso: string): boolean {
  return Date.parse(iso) > Date.now();
}
