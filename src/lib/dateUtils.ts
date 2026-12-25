const IST_OFFSET_MS = 330 * 60_000;

export function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Returns today's calendar date in Asia/Kolkata (IST) as a UTC midnight Date object.
 */
export function todayIST(): Date {
  const istNow = new Date(Date.now() + IST_OFFSET_MS);
  const istIso = istNow.toISOString().slice(0, 10);
  return new Date(`${istIso}T00:00:00Z`);
}

export function todayUTC(): Date {
  return todayIST();
}

export function shiftDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function formatDisplayDate(iso: string): string {
  if (!iso) return '';
  return iso.split('-').reverse().join('/');
}

export function formatIstDateTime(value: string | null | undefined): string {
  if (!value) return 'Never';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return (
    d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }) + ' IST'
  );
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
      const t = todayIST();
      return [toIsoDate(t), toIsoDate(t)];
    },
  },
  {
    label: 'Yesterday',
    getRange: () => {
      const y = shiftDays(todayIST(), -1);
      return [toIsoDate(y), toIsoDate(y)];
    },
  },
  {
    label: 'Last 7 days',
    getRange: () => {
      const t = todayIST();
      return [toIsoDate(shiftDays(t, -6)), toIsoDate(t)];
    },
  },
  {
    label: 'Last 30 days',
    getRange: () => {
      const t = todayIST();
      return [toIsoDate(shiftDays(t, -29)), toIsoDate(t)];
    },
  },
  {
    label: 'This month',
    getRange: () => {
      const t = todayIST();
      const start = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1));
      const end = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0));
      return [toIsoDate(start), toIsoDate(end)];
    },
  },
  {
    label: 'Last month',
    getRange: () => {
      const t = todayIST();
      const start = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, 1));
      const end = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 0));
      return [toIsoDate(start), toIsoDate(end)];
    },
  },
];
