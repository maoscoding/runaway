/**
 * Links attached to runs. Strava is links only: we never call the Strava API,
 * we just store the URL the runner chose to share. A Strava (or Garmin) activity
 * link also acts as soft proof for a manual run.
 */

export type LinkKind = 'strava_activity' | 'garmin_activity' | 'parkrun' | 'other';

const PATTERNS: { kind: LinkKind; pattern: RegExp }[] = [
  { kind: 'strava_activity', pattern: /^https?:\/\/(www\.|m\.)?strava\.com\/activities\/\d+/i },
  { kind: 'strava_activity', pattern: /^https?:\/\/strava\.app\.link\/\w+/i },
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

/**
 * Whether a link is a Strava activity link: a strava.com/activities/… URL, or the
 * strava.app.link short link the Strava app's Share button makes.
 * This only checks the link's shape. It never opens the link or compares the stats:
 * friends check each other's activities themselves.
 */
export function isStravaActivityLink(input: string): boolean {
  const url = normaliseLink(input);
  return url !== null && classifyLink(url) === 'strava_activity';
}

/** Whether a run has at least one Strava activity link attached. */
export function hasStravaLink(attachments: { kind: 'photo' | 'link'; url: string }[]): boolean {
  return attachments.some((a) => a.kind === 'link' && isStravaActivityLink(a.url));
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
