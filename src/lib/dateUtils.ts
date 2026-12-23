export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function todayUTC(): Date {
  return new Date(`${toIsoDate(new Date())}T00:00:00Z`);
}

export function shiftDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function formatDisplayDate(iso: string): string {
  if (!iso) return '';
  return iso.split('-').reverse().join('/');
}

export function parseDisplayDate(value: string): string {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return '';
  const candidate = `${match[3]}-${match[2]}-${match[1]}`;
  const date = new Date(`${candidate}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && toIsoDate(date) === candidate ? candidate : '';
}

export const DATE_PRESETS: Array<{ label: string; getRange: () => [string, string] }> = [
  {
    label: 'Today',
    getRange: () => {
      const t = todayUTC();
      return [toIsoDate(t), toIsoDate(t)];
    },
  },
  {
    label: 'Yesterday',
    getRange: () => {
      const y = shiftDays(todayUTC(), -1);
      return [toIsoDate(y), toIsoDate(y)];
    },
  },
  {
    label: 'Last 7 days',
    getRange: () => {
      const t = todayUTC();
      return [toIsoDate(shiftDays(t, -6)), toIsoDate(t)];
    },
  },
  {
    label: 'Last 30 days',
    getRange: () => {
      const t = todayUTC();
      return [toIsoDate(shiftDays(t, -29)), toIsoDate(t)];
    },
  },
  {
    label: 'This month',
    getRange: () => {
      const t = todayUTC();
      const start = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1));
      const end = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0));
      return [toIsoDate(start), toIsoDate(end)];
    },
  },
  {
    label: 'Last month',
    getRange: () => {
      const t = todayUTC();
      const start = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, 1));
      const end = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 0));
      return [toIsoDate(start), toIsoDate(end)];
    },
  },
];

export function formatUtcTimestamp(raw: string): string {
  if (!raw) return '—';
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    return `${raw.slice(0, 10)} ${raw.slice(11, 19)}`;
  }
  return raw;
}
