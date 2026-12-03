/**
 * Links attached to runs. Strava is links only: we never call the Strava API,
 * we just store the URL the runner chose to share. A Strava (or Garmin) activity
 * link also acts as soft proof for a manual run.
 */

export type LinkKind = 'strava_activity' | 'garmin_activity' | 'parkrun' | 'other';

const PATTERNS: { kind: LinkKind; pattern: RegExp }[] = [
  { kind: 'strava_activity', pattern: /^https:\/\/(www\.)?strava\.com\/activities\/\d+/i },
  { kind: 'strava_activity', pattern: /^https:\/\/strava\.app\.link\/\w+/i },
  { kind: 'garmin_activity', pattern: /^https:\/\/connect\.garmin\.com\/(modern\/)?activity\/\d+/i },
  { kind: 'parkrun', pattern: /^https:\/\/(www\.)?parkrun\.[a-z.]+\//i },
];

const HTTP_URL = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;

export function normaliseLink(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return HTTP_URL.test(withScheme) ? withScheme : null;
}

export function classifyLink(url: string): LinkKind {
  return PATTERNS.find((p) => p.pattern.test(url))?.kind ?? 'other';
}

/** Whether a link is good enough to count as "proof" for the trust badge. */
export function isProofLink(url: string): boolean {
  const kind = classifyLink(url);
  return kind === 'strava_activity' || kind === 'garmin_activity' || kind === 'parkrun';
}

export const LINK_LABELS: Record<LinkKind, string> = {
  strava_activity: 'Strava activity',
  garmin_activity: 'Garmin Connect activity',
  parkrun: 'parkrun result',
  other: 'Link',
};
