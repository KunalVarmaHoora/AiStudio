import type { AuditEntry, AuditView, CustomColumn, PersistedAuditState } from '../types/audit';

export const STORAGE_KEY = 'hoora-audit-v2';

export const AUDIT_STATUSES = [
  'Not reviewed',
  'Correct',
  'Incorrect',
  'Needs review',
] as const;

export const GROUPS: Record<AuditView, [number, number]> = {
  Partner: [23, 29],
  Customer: [29, 34],
  Hoora: [34, 39],
};

export const VIEWS: AuditView[] = ['Partner', 'Customer', 'Hoora'];

export const HEADERS: string[] = (() => {
  const base = [
    'BookingId',
    'Booking type Package',
    'booking created date',
    'booking time',
    'Timelogs: CreatedAt',
    'booking Medium',
    'booking status',
    'Customer ID',
    'city',
    'quadrant name',
    'service name',
    'service amount',
    'Rescheduled',
  ];
  const noteGroups: Array<[string, string]> = [
    ['admin', 'note,comment,createdAt,createdBy,source'],
    ['nonRefundReason', 'note,comment,createdBy,createdAt,source'],
    ['partner', 'note,comment,createdBy,createdAt,source,evidence'],
    ['customer', 'note,comment,createdAt,createdBy,source'],
    ['hoora', 'note,comment,createdBy,createdAt,source'],
  ];
  for (const [group, fields] of noteGroups) {
    for (const field of fields.split(',')) {
      base.push(`cancelNotes ${group} ${field}`);
    }
  }
  return base;
})();

const E = '(Bucket Wash) Exterior Ceramic Wash & Tyre Polish Only';
const F = 'Exterior Pressure Foam Wash & Tyre Polish Only';
const I = 'Interior Deep Cleaning Only';
const A = 'Admin Panel';
const C = 'Customer App';
const d = (s: string) => `2026-12-${s}Z`;

function mk(
  id: string,
  type: string,
  cr: string,
  time: string,
  log: string,
  med: string,
  cust: string,
  city: string,
  q: string,
  svc: string,
  amt: string,
  ...groups: Array<[number, ...string[]]>
): string[] {
  const r = Array<string>(HEADERS.length).fill('');
  [id, type, d(cr), d(time), d(log), med, 'Cancelled', cust, city, `Quadrant ${q}`, svc, amt].forEach(
    (v, i) => {
      r[i] = v;
    },
  );
  groups.forEach(([at, ...vals]) => {
    vals.forEach((x, i) => {
      r[at + i] = x;
    });
  });
  return r;
}

const n1 =
  'I:- sp side medical issue\nR:- i called cx and now cx wants to cancel this booking so proceed for cancellation and ';
const gtd = 'GTD cancellation approved by Operations';

export function createSampleRows(): string[][] {
  const sample = [
    mk(
      '6b15c7d6c800f955986112fc',
      'WhatsappBooking',
      '06T20:38:46.807',
      '07T07:45:00',
      '06T20:38:46.808',
      'Express',
      '68edf8950be4ca40a6504ccd',
      'Bengaluru',
      '72',
      F,
      '599',
      [
        19,
        `${n1}no refund because this is express booking`,
        'Himani Dongre',
        d('07T05:30:17.902'),
        A,
      ],
      [
        23,
        'Emergency Leave',
        `${n1}no refund because this is express booking`,
        'Himani Dongre',
        d('07T05:30:17.902'),
        A,
        '[]',
      ],
    ),
    mk(
      '6b15d473e48b7bcbbb3164c3',
      'OD',
      '06T21:32:35.731',
      '08T02:45:00',
      '06T09:07:26.886',
      'app',
      '65412bb24111e640cb2e7888',
      'Hyderabad',
      '74',
      E,
      '283',
      [
        34,
        'Process Error (Internal mistake)',
        ' cx want to cancel this booking due to vehical not available... cx has complaint about reschedule without his concern... cx want bank refund Rs99. as per cx request doing same.',
        'Chetan Barsagade',
        d('08T04:30:47.728'),
        A,
      ],
    ),
    mk(
      '6b15f9f5e48b7bcbbb317569',
      'OD',
      '07T00:12:37.757',
      '07T03:00:00',
      '06T11:39:26.418',
      'web',
      '6b0bb12a56b1a9a9393057fe',
      'Kolkata',
      '33',
      E,
      '541',
      [
        23,
        'Time Delay (Late Arrival)',
        'Issue:- sp is not reached at the cx location and there is no bda is available for kolkata city and the is calling third time to the customer support team so with th epermission of TL mansiResolution:- i am cancel the booking and procees the refund in hoora points ',
        'Shahana Faruqui',
        d('07T03:22:09.869'),
        A,
        '[]',
      ],
    ),
    mk(
      '6b1641f9c800f955986af982',
      'RS',
      '07T05:19:55.655',
      '07T05:45:00',
      '07T05:19:55.655',
      'app',
      '658ead6b71bc5a677993d956',
      'Nagpur',
      '25',
      I,
      '1965',
      [
        34,
        'Unassigned Booking',
        'I: Unassigned Booking.\nR: CX told to cancel the booking and provide refund in opm',
        'Vaibhav Gupta',
        d('07T05:45:15.259'),
        A,
      ],
    ),
    mk(
      '6b165a33c800f9559870cbe7',
      'RS',
      '07T07:03:17.893',
      '11T08:30:00',
      '07T07:03:17.893',
      'app',
      '6b16500bd77e5e9864939514',
      'Delhi NCR',
      '100',
      E,
      '460',
      [34, 'Weather / Climate Issue', 'Test booking', 'Mangesh Neul ', d('07T09:14:40.546'), A],
    ),
    mk(
      '6b1673b0c800f9559875c9f9',
      'WhatsappBooking',
      '07T08:52:00.469',
      '08T04:30:00',
      '07T08:52:00.469',
      'Express',
      '699b31cbeac0d06669a0d47a',
      'Varanasi',
      '15',
      E,
      '399',
      [
        29,
        'Other  The process does not suit me ',
        ' The process does not suit me ',
        d('07T09:20:54.457'),
        'Ravindra Bhushan',
        C,
      ],
    ),
    mk(
      '6b169a2a135d8dded7dd4278',
      'MP',
      '07T11:36:11.956',
      '13T05:30:00',
      '07T11:36:11.955',
      'app',
      '68deccd0ba1b2f2fe223daff',
      'Ahmedabad',
      '22',
      F,
      '787',
      [
        29,
        'Service Customization Request Wants to change vehicle or service type',
        '',
        d('07T11:53:41.333'),
        'jigar joshi',
        C,
      ],
    ),
    mk(
      '6b1661cbe48b7bcbbb394fd8',
      'MP',
      '07T07:35:39.795',
      '07T10:30:00',
      '06T10:50:04.440',
      'app',
      '67f227f86200e4318a6c22ba',
      'Jaipur',
      '33',
      E,
      '252',
      [18, 'Customer Unavailable', gtd, 'Shailesh Meshram', d('07T12:31:49.166'), A],
      [29, 'Customer Unavailable', gtd, d('07T12:31:49.166'), 'Shailesh Meshram', A],
    ),
    mk(
      '6b16a7cf428ad8cba47070ed',
      'OD',
      '07T12:34:23.868',
      '09T07:30:00',
      '06T13:45:18.560',
      'app',
      '67eedd150c982804c86ba461',
      'Lucknow',
      '33',
      I,
      '995',
      [
        29,
        'Not Available for Service Unavailable at scheduled time',
        '',
        d('07T12:37:42.396'),
        'Anshul Maheshwari',
        C,
      ],
    ),
    mk(
      '6b168b9ec800f955987b4531',
      'MP',
      '07T10:34:09.248',
      '10T02:30:00',
      '07T10:34:09.248',
      'app',
      '65faad44b914b825e7583e96',
      'Delhi NCR',
      '105',
      F,
      '506',
      [
        23,
        'SP Unavailable (No supply in location / Left job)',
        'Partner not available',
        'Auto Cancel Cron',
        '2026-12-08T00:30:09.225Z',
        A,
        '[]',
      ],
    ),
    mk(
      '6b162d13c800f9559866620e',
      'Bundle_Service',
      '07T03:50:43.987',
      '08T01:30:00',
      '07T03:50:43.987',
      '',
      '6b162bbcd77e5e9864938448',
      'Bengaluru',
      '60',
      F,
      '420',
      [
        19,
        'I:- cx location is 20km away\nR:- (incoming) cx wants to cancel this booking so proceed for cancellation and no refund because this is Bundle service',
        'Himani Dongre',
        d('08T01:58:14.944'),
        A,
      ],
      [
        34,
        'Long Distance (Above 15 KM)',
        'I:- cx location is 20km away\nR:- (incoming) cx wants to cancel this booking so proceed for cancellation and no refund because this is Bundle service',
        'Himani Dongre',
        d('08T01:58:14.944'),
        A,
      ],
    ),
    mk(
      '6b163cdbe48b7bcbbb34fe57',
      'Society_Booking',
      '07T04:58:03.912',
      '08T02:30:00',
      '07T04:58:03.912',
      'app',
      '68273df4f806f1101624c114',
      'Mumbai',
      '108',
      E,
      '229.75',
      [18, 'Customer Unavailable', gtd, 'Chandshri Gajbhiye', d('08T02:58:59.212'), A],
      [29, 'Customer Unavailable', gtd, d('08T02:58:59.212'), 'Chandshri Gajbhiye', A],
    ),
  ];
  sample[11][4] = '2026-11-13T13:57:17.831Z';
  return sample.map(sanitizeRow);
}

export function sanitizeRow(row: string[]): string[] {
  const copy = Array.from({ length: HEADERS.length }, (_, i) => row[i] ?? '');
  for (let i = 18; i < 23; i++) {
    copy[i] = '';
  }
  return copy;
}

export function hasGroupNote(row: string[], group: AuditView): boolean {
  const [start, end] = GROUPS[group];
  return row.slice(start, end).some((val, i) => start + i !== 28 && Boolean(val) && val !== '[]');
}

export function isCancelled(row: string[]): boolean {
  return /^cancelled$|^canceled$/i.test(row[6] ?? '');
}

export function isCompleted(row: string[]): boolean {
  return /^completed$/i.test(row[6] ?? '');
}

export function parseAmount(row: string[]): number {
  return Number(String(row[11] ?? '').replace(/[,₹]/g, '')) || 0;
}

export function formatINR(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function getVisibleColumns(view: AuditView): number[] {
  const [start, end] = GROUPS[view];
  const base = Array.from({ length: 13 }, (_, i) => i);
  const groupCols = Array.from({ length: end - start }, (_, i) => start + i).filter((i) => i !== 28);
  return [...base, ...groupCols];
}

export function loadInitialState(): PersistedAuditState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedAuditState>;
      if (Array.isArray(parsed.rows)) {
        const cleanAudit: Record<string, AuditEntry> = {};
        if (parsed.audit && typeof parsed.audit === 'object') {
          for (const [id, entry] of Object.entries(parsed.audit)) {
            if (entry && typeof entry === 'object') {
              const next = { ...entry };
              delete next.refund;
              cleanAudit[id] = next;
            }
          }
        }
        const cleanCols: CustomColumn[] = Array.isArray(parsed.cols)
          ? parsed.cols.filter((c) => c && typeof c.name === 'string' && typeof c.key === 'string')
          : [];
        return {
          rows: parsed.rows.map(sanitizeRow),
          audit: cleanAudit,
          cols: cleanCols,
          origin: typeof parsed.origin === 'string' ? parsed.origin : 'Original sample data',
        };
      }
    }
  } catch {
    // Fall back to sample data if localStorage is unavailable or corrupted
  }
  return {
    rows: createSampleRows(),
    audit: {},
    cols: [],
    origin: 'Original sample data',
  };
}

export function saveState(state: PersistedAuditState): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function formatHeaderLabel(header: string): string {
  return header.replace(/^cancelNotes\s+/i, '');
}
