import { normaliseLink } from '@/domain/links';
import { trustLevelFor } from '@/domain/trust';
import type { Attachment, Run } from '@/domain/types';

import type { NewRunInput } from './repository';

/** Turns the manual-entry form into a Run with attachments and a trust level. */
export function buildManualRun(input: NewRunInput, ids: { runId: string; userId: string; now: string }): Run {
  const links = input.links.map(normaliseLink).filter((l): l is string => l !== null);
  const attachments: Attachment[] = [
    ...input.photoUris.map((url, i) => ({
      id: `${ids.runId}-p${i}`,
      runId: ids.runId,
      kind: 'photo' as const,
      url,
      order: i,
    })),
    ...links.map((url, i) => ({
      id: `${ids.runId}-l${i}`,
      runId: ids.runId,
      kind: 'link' as const,
      url,
      order: input.photoUris.length + i,
    })),
  ];
  return {
    id: ids.runId,
    userId: ids.userId,
    source: 'manual',
    activityType: input.activityType,
    startTime: input.startTime,
    durationS: input.durationS,
    distanceM: input.distanceM,
    trustLevel: trustLevelFor({ source: 'manual', hasRoute: false, attachmentCount: attachments.length }),
    hasRoute: false,
    note: input.note?.trim() || undefined,
    mood: input.mood,
    attachments,
    createdAt: ids.now,
  };
}
