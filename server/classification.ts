import { parseSourceTimestamp } from './time.ts';

export type CancellationCategory = 'Partner' | 'Customer' | 'Hoora' | 'Unmapped';
export type ClassificationStatus =
  | 'classified'
  | 'unmapped_missing'
  | 'unmapped_unknown'
  | 'unmapped_conflict';

export interface CancellationInput {
  partnerNote?: string;
  partnerComment?: string;
  partnerCreatedBy?: string;
  partnerCreatedAt?: string;
  partnerSource?: string;
  partnerEvidence?: string;
  customerNote?: string;
  customerComment?: string;
  customerCreatedBy?: string;
  customerCreatedAt?: string;
  customerSource?: string;
  hooraNote?: string;
  hooraComment?: string;
  hooraCreatedBy?: string;
  hooraCreatedAt?: string;
  hooraSource?: string;
  flatSource?: string;
  flatReason?: string;
  flatComment?: string;
  flatCancelledBy?: string;
  flatCancelledAt?: string;
}

export interface ClassificationResult {
  cancellationCategory: CancellationCategory;
  classificationStatus: ClassificationStatus;
  classificationReason: string;
  cancellationSource: string;
  cancellationReason: string;
  cancellationComment: string;
  cancelledBy: string;
  cancelledAtRaw: string;
  cancelledAtUtc: string;
  cancelledAtMs: number | null;
  cancelledDateIst: string;
  sourceNoteGroup: 'partner' | 'customer' | 'hoora' | 'flat' | 'multiple' | 'none';
}

interface CandidateEvent {
  group: 'partner' | 'customer' | 'hoora' | 'flat';
  source: string;
  note: string;
  comment: string;
  createdBy: string;
  createdAt: string;
}

const SOURCE_DICTIONARY: Record<string, Exclude<CancellationCategory, 'Unmapped'>> = {
  'partner app': 'Partner',
  'customer app': 'Customer',
  'customer website': 'Customer',
  'customer web': 'Customer',
  'admin panel': 'Hoora',
  'admin panel auto cancel cron': 'Hoora',
  'auto cancel cron': 'Hoora',
  'admin auto cancel': 'Hoora',
  'admin cron': 'Hoora',
  'hoora admin panel': 'Hoora',
  'hoora admin': 'Hoora',
  'hoora ops': 'Hoora',
};

export function normalizeCancellationSource(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

export function mapVerifiedCancellationSource(
  rawSource: string,
): Exclude<CancellationCategory, 'Unmapped'> | null {
  const norm = normalizeCancellationSource(rawSource);
  if (!norm) return null;
  return SOURCE_DICTIONARY[norm] ?? null;
}

function cleanField(val: string | undefined): string {
  const trimmed = (val ?? '').trim();
  if (!trimmed || trimmed === '[]' || trimmed.toLowerCase() === 'null') return '';
  return trimmed;
}

function isGroupPopulated(ev: CandidateEvent): boolean {
  return Boolean(ev.source || ev.note || ev.comment || ev.createdBy || ev.createdAt);
}

/**
 * Single centralized backend classification rule:
 * Classification strictly uses the verified actual cancellation source,
 * NEVER note group names, reasons, partner assignment, or booking medium.
 */
export function classifyCancellation(input: CancellationInput): ClassificationResult {
  const candidates: CandidateEvent[] = [
    {
      group: 'partner',
      source: cleanField(input.partnerSource),
      note: cleanField(input.partnerNote),
      comment: cleanField(input.partnerComment),
      createdBy: cleanField(input.partnerCreatedBy),
      createdAt: cleanField(input.partnerCreatedAt),
    },
    {
      group: 'customer',
      source: cleanField(input.customerSource),
      note: cleanField(input.customerNote),
      comment: cleanField(input.customerComment),
      createdBy: cleanField(input.customerCreatedBy),
      createdAt: cleanField(input.customerCreatedAt),
    },
    {
      group: 'hoora',
      source: cleanField(input.hooraSource),
      note: cleanField(input.hooraNote),
      comment: cleanField(input.hooraComment),
      createdBy: cleanField(input.hooraCreatedBy),
      createdAt: cleanField(input.hooraCreatedAt),
    },
    {
      group: 'flat',
      source: cleanField(input.flatSource),
      note: cleanField(input.flatReason),
      comment: cleanField(input.flatComment),
      createdBy: cleanField(input.flatCancelledBy),
      createdAt: cleanField(input.flatCancelledAt),
    },
  ];

  const populated = candidates.filter(isGroupPopulated);
  const withSource = populated.filter((ev) => Boolean(ev.source));

  const buildTimestampFields = (rawTs: string) => {
    const parsed = parseSourceTimestamp(rawTs);
    return {
      cancelledAtRaw: rawTs,
      cancelledAtUtc: parsed.utcIso,
      cancelledAtMs: parsed.epochMs,
      cancelledDateIst: parsed.istDate,
    };
  };

  if (withSource.length === 0) {
    const single = populated.length === 1 ? populated[0] : null;
    const ts = buildTimestampFields(single?.createdAt ?? '');
    return {
      cancellationCategory: 'Unmapped',
      classificationStatus: 'unmapped_missing',
      classificationReason:
        populated.length > 1
          ? 'Multiple note groups present without a cancellation source'
          : 'Cancellation source is missing',
      cancellationSource: '',
      cancellationReason: single?.note ?? '',
      cancellationComment: single?.comment ?? '',
      cancelledBy: single?.createdBy ?? '',
      ...ts,
      sourceNoteGroup: populated.length === 0 ? 'none' : populated.length === 1 ? populated[0].group : 'multiple',
    };
  }

  // Check all candidate events with a source
  const resolvedPairs = withSource.map((ev) => ({
    ev,
    category: mapVerifiedCancellationSource(ev.source),
  }));

  // If more than one group has active notes/sources, verify they do not conflict
  const uniqueSourceStrings = new Set(withSource.map((ev) => normalizeCancellationSource(ev.source)));
  const distinctCategories = new Set(resolvedPairs.map((p) => p.category ?? 'UNMAPPED'));
  const noteOnlyGroupsWithoutSource = populated.filter((ev) => !ev.source && ev.group !== 'flat');

  // If multiple groups have different sources or categories, OR a note group without source conflicts
  if (
    distinctCategories.size > 1 ||
    (withSource.length > 1 && uniqueSourceStrings.size > 1 && !distinctCategories.has('Hoora')) ||
    (noteOnlyGroupsWithoutSource.length > 0 && withSource.length >= 1)
  ) {
    // Do not arbitrarily prioritize Partner, Customer, or Hoora or guess latest note
    const combinedSources = withSource.map((ev) => `${ev.group}:${ev.source}`).join(' | ');
    return {
      cancellationCategory: 'Unmapped',
      classificationStatus: 'unmapped_conflict',
      classificationReason: `Conflicting cancellation event sources detected (${combinedSources})`,
      cancellationSource: withSource.map((e) => e.source).join(' / '),
      cancellationReason: withSource[0]?.note ?? '',
      cancellationComment: withSource[0]?.comment ?? '',
      cancelledBy: withSource[0]?.createdBy ?? '',
      ...buildTimestampFields(withSource[0]?.createdAt ?? ''),
      sourceNoteGroup: 'multiple',
    };
  }

  // Also flag if two different group events both have non-empty sources mapping to the same category
  // ONLY if their timestamps or reasons clearly represent different conflicting events
  if (withSource.length > 1 && uniqueSourceStrings.size > 1) {
    const combinedSources = withSource.map((ev) => `${ev.group}:${ev.source}`).join(' | ');
    return {
      cancellationCategory: 'Unmapped',
      classificationStatus: 'unmapped_conflict',
      classificationReason: `Multiple distinct cancellation sources present (${combinedSources})`,
      cancellationSource: withSource.map((e) => e.source).join(' / '),
      cancellationReason: withSource[0]?.note ?? '',
      cancellationComment: withSource[0]?.comment ?? '',
      cancelledBy: withSource[0]?.createdBy ?? '',
      ...buildTimestampFields(withSource[0]?.createdAt ?? ''),
      sourceNoteGroup: 'multiple',
    };
  }

  const primary = resolvedPairs[0];
  const ts = buildTimestampFields(primary.ev.createdAt);

  if (!primary.category) {
    return {
      cancellationCategory: 'Unmapped',
      classificationStatus: 'unmapped_unknown',
      classificationReason: `Unrecognized cancellation source '${primary.ev.source}' requires Admin verification`,
      cancellationSource: primary.ev.source,
      cancellationReason: primary.ev.note,
      cancellationComment: primary.ev.comment,
      cancelledBy: primary.ev.createdBy,
      ...ts,
      sourceNoteGroup: withSource.length > 1 ? 'multiple' : primary.ev.group,
    };
  }

  return {
    cancellationCategory: primary.category,
    classificationStatus: 'classified',
    classificationReason: `Verified source '${primary.ev.source}' (${primary.ev.group} group) -> ${primary.category}`,
    cancellationSource: primary.ev.source,
    cancellationReason: primary.ev.note,
    cancellationComment: primary.ev.comment,
    cancelledBy: primary.ev.createdBy,
    ...ts,
    sourceNoteGroup: withSource.length > 1 ? 'multiple' : primary.ev.group,
  };
}

