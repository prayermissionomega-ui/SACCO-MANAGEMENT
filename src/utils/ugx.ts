/**
 * Exact integer arithmetic & formatting helpers for Ugandan Shillings (UGX)
 * and the Jan–Dec 52-week SACCO calendar.
 */

export function parseWholeUgx(input: string | number): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) return 0;
    return Math.round(input);
  }
  const trimmed = input.trim();
  if (trimmed.startsWith('-')) return 0;
  const cleaned = trimmed.replace(/[^0-9]/g, '');
  if (!cleaned) return 0;
  const parsed = Number.parseInt(cleaned, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function sumUgx(amounts: number[]): number {
  let total = 0;
  for (const amt of amounts) {
    total += Math.round(Number.isFinite(amt) ? amt : 0);
  }
  return total;
}

export function formatUgx(amount: number): string {
  const whole = Math.round(Number.isFinite(amount) ? amount : 0);
  return `UGX ${whole.toLocaleString('en-UG')}`;
}

export function formatCompactUgx(amount: number): string {
  const whole = Math.round(Number.isFinite(amount) ? amount : 0);
  return whole.toLocaleString('en-UG');
}

export interface SavingWeekSpan {
  weekNumber: number;
  startDate: string;
  endDate: string;
  label: string;
}

export function getLocalIsoDate(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface CurrentDateDetails {
  year: number;
  weekNumber: number;
  dayName: string;
  shortDayName: string;
  formattedDate: string;
  isoDate: string;
  weekSpan: SavingWeekSpan;
  displayLabel: string;
}

export function getSavingWeekSpan(year: number, weekNumber: number): SavingWeekSpan {
  const clamped = Math.max(1, Math.min(52, Math.floor(weekNumber)));
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const start = new Date(jan1.getTime() + (clamped - 1) * 7 * 86400000);
  const end =
    clamped === 52
      ? new Date(Date.UTC(year, 11, 31))
      : new Date(start.getTime() + 6 * 86400000);

  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const startStr = fmt(start);
  const endStr = fmt(end);
  return {
    weekNumber: clamped,
    startDate: startStr,
    endDate: endStr,
    label: `Week ${clamped} (${startStr} to ${endStr})`,
  };
}

export function getCurrentSavingWeek(date = new Date()): { year: number; weekNumber: number } {
  const year = date.getFullYear();
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const current = new Date(Date.UTC(year, date.getMonth(), date.getDate()));
  const diffDays = Math.floor((current.getTime() - jan1.getTime()) / 86400000);
  const weekNumber = Math.max(1, Math.min(52, Math.floor(diffDays / 7) + 1));
  return { year, weekNumber };
}

export function getCurrentDateDetails(date = new Date()): CurrentDateDetails {
  const { year, weekNumber } = getCurrentSavingWeek(date);
  const dayName = date.toLocaleDateString('en-UG', { weekday: 'long' });
  const shortDayName = date.toLocaleDateString('en-UG', { weekday: 'short' });
  const formattedDate = date.toLocaleDateString('en-UG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const isoDate = getLocalIsoDate(date);
  const weekSpan = getSavingWeekSpan(year, weekNumber);
  return {
    year,
    weekNumber,
    dayName,
    shortDayName,
    formattedDate,
    isoDate,
    weekSpan,
    displayLabel: `${dayName}, ${formattedDate} · Week ${weekNumber} of 52`,
  };
}

export function getSavingWeekForIsoDate(isoDate: string): { year: number; weekNumber: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  const parsed = new Date(y, m - 1, d);
  if (parsed.getFullYear() !== y || parsed.getMonth() !== m - 1 || parsed.getDate() !== d) {
    return null;
  }
  return getCurrentSavingWeek(parsed);
}

export function isSmsEligibleCategoryName(categoryName: string, configuredTarget = 'Saving'): boolean {
  const normalizedTarget = (configuredTarget || 'Saving').trim().toLowerCase();
  const normalizedCat = categoryName.trim().toLowerCase();
  if (!normalizedTarget || !normalizedCat) return false;
  if (normalizedCat === normalizedTarget) return true;
  if (
    (normalizedTarget === 'saving' && normalizedCat === 'savings') ||
    (normalizedTarget === 'savings' && normalizedCat === 'saving')
  ) {
    return true;
  }
  return false;
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function sanitizeIdSegment(val: string): string {
  return val.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
}

export function normalizeUgandaPhone(phone: string): { valid: boolean; normalized: string; reason?: string } {
  const trimmed = phone.trim().replace(/[\s()-]/g, '');
  if (!trimmed) {
    return { valid: false, normalized: '', reason: 'Missing telephone number' };
  }
  let normalized = trimmed;
  if (/^07\d{8}$/.test(trimmed)) {
    normalized = trimmed;
  } else if (/^7\d{8}$/.test(trimmed)) {
    normalized = `0${trimmed}`;
  } else if (/^2567\d{8}$/.test(trimmed)) {
    normalized = trimmed;
  } else if (/^\+2567\d{8}$/.test(trimmed)) {
    normalized = trimmed;
  } else if (/^\+\d{10,15}$/.test(trimmed)) {
    normalized = trimmed;
  } else {
    return {
      valid: false,
      normalized: trimmed,
      reason: 'Invalid telephone number format (expected 07XXXXXXXX, 2567XXXXXXXX, or +2567XXXXXXXX)',
    };
  }
  return { valid: true, normalized };
}
