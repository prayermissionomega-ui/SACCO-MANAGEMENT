import type { SmsContentOptions } from '../types/sacco.ts';
import { formatCompactUgx } from './ugx.ts';

// Standard GSM-7 basic character set + extension table (2 septets each)
const GSM7_BASIC = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\x1bÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà".split('')
);
const GSM7_EXT = new Set('^{}\\[~]|€'.split(''));

export interface SmsSegmentAnalysis {
  encoding: 'GSM-7' | 'Unicode';
  charCount: number;
  limit: number;
  segmentCount: number;
  fitsOneSegment: boolean;
}

export function analyzeSmsEncoding(text: string): SmsSegmentAnalysis {
  let septets = 0;
  let isUnicode = false;

  for (const ch of text) {
    if (GSM7_BASIC.has(ch)) {
      septets += 1;
    } else if (GSM7_EXT.has(ch)) {
      septets += 2;
    } else {
      isUnicode = true;
      break;
    }
  }

  if (isUnicode) {
    const charCount = text.length;
    const limit = 70;
    const segmentCount = charCount === 0 ? 0 : charCount <= 70 ? 1 : Math.ceil(charCount / 67);
    return {
      encoding: 'Unicode',
      charCount,
      limit,
      segmentCount,
      fitsOneSegment: charCount > 0 && charCount <= limit,
    };
  }

  const limit = 160;
  const segmentCount = septets === 0 ? 0 : septets <= 160 ? 1 : Math.ceil(septets / 153);
  return {
    encoding: 'GSM-7',
    charCount: septets,
    limit,
    segmentCount,
    fitsOneSegment: septets > 0 && septets <= limit,
  };
}

export interface PreparedSmsInput {
  saccoName: string;
  memberName: string;
  groupName: string;
  weekNumber: number;
  year: number;
  recordingDate?: string;
  weekTotalUgx: number;
  primaryCategoryName: string;
  primaryCategoryUgx: number;
  extraCategoriesSummary?: string;
  accumulatedBalanceUgx: number;
  options: SmsContentOptions;
}

export interface PreparedSmsResult {
  originalMessage: string;
  finalMessage: string;
  analysis: SmsSegmentAnalysis;
  omittedFields: string[];
  wasShortened: boolean;
  blocked: boolean;
  blockReason?: string;
}

function buildText(
  input: PreparedSmsInput,
  flags: {
    includeSacco: boolean;
    includeMemberName: boolean;
    useFirstNameOnly: boolean;
    includeGroupName: boolean;
    abbreviateGroup: boolean;
    includeWeek: boolean;
    includeDate: boolean;
    includePrimaryCategory: boolean;
    includeExtraCategories: boolean;
    includeBalance: boolean;
  }
): string {
  const parts: string[] = [];
  const greeting = (input.options.messageGreeting || 'Dear').trim().slice(0, 16) || 'Dear';

  if (flags.includeSacco && input.saccoName) {
    parts.push(input.saccoName.trim().slice(0, 18));
  }
  if (flags.includeMemberName) {
    const cleanName = flags.useFirstNameOnly
      ? input.memberName.trim().split(/\s+/)[0] || input.memberName.trim()
      : input.memberName.trim();
    parts.push(`${greeting} ${cleanName}`);
  }
  if (flags.includeGroupName && input.groupName.trim()) {
    const grp = flags.abbreviateGroup
      ? input.groupName.trim().slice(0, 12)
      : input.groupName.trim();
    parts.push(`Grp:${grp}`);
  }
  if (flags.includeWeek) {
    parts.push(`W${input.weekNumber}/${input.year}`);
  }
  if (flags.includeDate && input.recordingDate) {
    parts.push(input.recordingDate.trim());
  }

  if (input.options.includeAmount) {
    const amtStr = `WeekPaid:UGX ${formatCompactUgx(input.weekTotalUgx)}`;
    if (flags.includePrimaryCategory && input.primaryCategoryName) {
      parts.push(`${amtStr}(${input.primaryCategoryName.trim().slice(0, 12)})`);
    } else {
      parts.push(amtStr);
    }
  }

  if (flags.includeBalance) {
    parts.push(`TotalSaving:UGX ${formatCompactUgx(input.accumulatedBalanceUgx)}`);
  }

  if (flags.includeExtraCategories && input.extraCategoriesSummary) {
    parts.push(`Other:${input.extraCategoriesSummary}`);
  }

  // Normalize smart quotes to ASCII so accidental Unicode triggers are minimized
  return parts
    .join(', ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .trim();
}

export function prepareSingleSegmentSms(input: PreparedSmsInput): PreparedSmsResult {
  const baseFlags = {
    includeSacco: true,
    includeMemberName: input.options.includeMemberName,
    useFirstNameOnly: false,
    includeGroupName: input.options.includeGroupName,
    abbreviateGroup: false,
    includeWeek: input.options.includeWeekNumber,
    includeDate: Boolean(input.options.includeDate && input.recordingDate),
    includePrimaryCategory: input.options.includeCategory,
    includeExtraCategories:
      input.options.includeExtraCategories && Boolean(input.extraCategoriesSummary),
    includeBalance: input.options.includeAccumulatedBalance,
  };

  const originalMessage = buildText(input, baseFlags);
  let analysis = analyzeSmsEncoding(originalMessage);

  if (analysis.fitsOneSegment) {
    return {
      originalMessage,
      finalMessage: originalMessage,
      analysis,
      omittedFields: [],
      wasShortened: false,
      blocked: false,
    };
  }

  // Predefined priority-order shortening steps:
  // Always keep member name, weekly amount paid, and total Saving balance as highest priority.
  const omittedFields: string[] = [];
  const flags = { ...baseFlags };

  const steps: Array<{ label: string; apply: () => boolean }> = [
    {
      label: 'Additional savings categories',
      apply: () => {
        if (!flags.includeExtraCategories) return false;
        flags.includeExtraCategories = false;
        return true;
      },
    },
    {
      label: 'Recording date',
      apply: () => {
        if (!flags.includeDate) return false;
        flags.includeDate = false;
        return true;
      },
    },
    {
      label: 'Category label',
      apply: () => {
        if (!flags.includePrimaryCategory) return false;
        flags.includePrimaryCategory = false;
        return true;
      },
    },
    {
      label: 'SACCO prefix',
      apply: () => {
        if (!flags.includeSacco) return false;
        flags.includeSacco = false;
        return true;
      },
    },
    {
      label: 'Abbreviated group name',
      apply: () => {
        if (!flags.includeGroupName || flags.abbreviateGroup) return false;
        flags.abbreviateGroup = true;
        return true;
      },
    },
    {
      label: 'Group name',
      apply: () => {
        if (!flags.includeGroupName) return false;
        flags.includeGroupName = false;
        return true;
      },
    },
    {
      label: 'Shortened member name (first name only)',
      apply: () => {
        if (!flags.includeMemberName || flags.useFirstNameOnly) return false;
        flags.useFirstNameOnly = true;
        return true;
      },
    },
    {
      label: 'Accumulated balance',
      apply: () => {
        if (!flags.includeBalance) return false;
        flags.includeBalance = false;
        return true;
      },
    },
  ];

  let candidate = originalMessage;
  for (const step of steps) {
    const changed = step.apply();
    if (!changed) continue;
    omittedFields.push(step.label);
    candidate = buildText(input, flags);
    analysis = analyzeSmsEncoding(candidate);
    if (analysis.fitsOneSegment) {
      return {
        originalMessage,
        finalMessage: candidate,
        analysis,
        omittedFields,
        wasShortened: true,
        blocked: false,
      };
    }
  }

  return {
    originalMessage,
    finalMessage: candidate,
    analysis,
    omittedFields,
    wasShortened: true,
    blocked: true,
    blockReason: `Message still exceeds 1 SMS segment (${analysis.charCount}/${analysis.limit} ${analysis.encoding} chars) after priority shortening.`,
  };
}
