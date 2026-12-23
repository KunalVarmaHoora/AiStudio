import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DATE_PRESETS,
  formatDisplayDate,
  parseDisplayDate,
  shiftDays,
  todayUTC,
  toIsoDate,
} from '../lib/dateUtils';

interface DateRangePickerProps {
  from: string;
  to: string;
  onApply: (from: string, to: string) => void;
  onClear: () => void;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export function DateRangePicker({ from, to, onApply, onClear }: DateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const [draftStart, setDraftStart] = useState('');
  const [draftEnd, setDraftEnd] = useState('');
  const [startText, setStartText] = useState('');
  const [endText, setEndText] = useState('');
  const [pickingEnd, setPickingEnd] = useState(false);
  const [monthCursor, setMonthCursor] = useState<Date>(() => {
    const t = todayUTC();
    return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1));
  });

  const containerRef = useRef<HTMLDivElement>(null);

  const openPicker = () => {
    setDraftStart(from);
    setDraftEnd(to);
    setStartText(formatDisplayDate(from));
    setEndText(formatDisplayDate(to));
    setPickingEnd(false);
    const anchor = from ? new Date(`${from}T00:00:00Z`) : todayUTC();
    setMonthCursor(new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1)));
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const calendarDays = useMemo(() => {
    const first = shiftDays(monthCursor, -monthCursor.getUTCDay());
    const todayStr = toIsoDate(todayUTC());
    return Array.from({ length: 42 }, (_, i) => {
      const date = shiftDays(first, i);
      const iso = toIsoDate(date);
      return {
        iso,
        day: date.getUTCDate(),
        outside: date.getUTCMonth() !== monthCursor.getUTCMonth(),
        isToday: iso === todayStr,
      };
    });
  }, [monthCursor]);

  const monthLabel = monthCursor.toLocaleDateString('en-GB', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const handlePickDay = (iso: string) => {
    if (!pickingEnd) {
      setDraftStart(iso);
      setStartText(formatDisplayDate(iso));
      setDraftEnd('');
      setEndText('');
      setPickingEnd(true);
    } else {
      let nextStart = draftStart;
      let nextEnd = iso;
      if (nextEnd < nextStart) {
        [nextStart, nextEnd] = [nextEnd, nextStart];
      }
      setDraftStart(nextStart);
      setDraftEnd(nextEnd);
      setStartText(formatDisplayDate(nextStart));
      setEndText(formatDisplayDate(nextEnd));
      setPickingEnd(false);
    }
  };

  const handlePreset = (getRange: () => [string, string]) => {
    const [s, e] = getRange();
    onApply(s, e);
    setOpen(false);
  };

  const canApply = Boolean(draftStart && draftEnd && draftStart <= draftEnd);

  const handleApply = () => {
    if (!canApply) return;
    onApply(draftStart, draftEnd);
    setOpen(false);
  };

  const handleClear = () => {
    onClear();
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : openPicker())}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`flex h-10 w-full min-w-[235px] items-center justify-between gap-2.5 rounded-lg border bg-white px-3 text-sm transition-colors sm:w-[252px] ${
          open
            ? 'border-[#16675b] text-[#18243a]'
            : 'border-slate-200 text-slate-700 hover:border-slate-300'
        }`}
      >
        <span
          className={`truncate whitespace-nowrap tabular-nums ${
            from ? 'font-medium text-[#18243a]' : 'text-slate-400'
          }`}
        >
          {from ? `${formatDisplayDate(from)} – ${formatDisplayDate(to)}` : 'Select Date Range'}
        </span>
        <Calendar className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Date range picker"
          className="absolute left-0 top-[calc(100%+6px)] z-50 w-[min(430px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"
        >
          <div className="flex flex-col sm:flex-row">
            <div className="flex flex-row flex-wrap gap-1 border-b border-slate-100 bg-slate-50/70 p-2 sm:w-[122px] sm:shrink-0 sm:flex-col sm:flex-nowrap sm:border-b-0 sm:border-r">
              {DATE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handlePreset(preset.getRange)}
                  className="whitespace-nowrap rounded-md px-2.5 py-2 text-left text-xs font-medium text-[#16675b] transition-colors hover:bg-[#e6f3f0]"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between border-b border-slate-100 px-2">
                <input
                  type="text"
                  value={startText}
                  placeholder="dd/MM/yyyy"
                  aria-label="Start date"
                  onFocus={() => setPickingEnd(false)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setStartText(val);
                    setDraftStart(parseDisplayDate(val));
                  }}
                  className={`h-11 w-[46%] min-w-0 border-0 border-b-2 bg-transparent text-center font-mono text-xs text-[#18243a] outline-none tabular-nums ${
                    !pickingEnd ? 'border-[#16675b]' : 'border-transparent'
                  }`}
                />
                <span className="text-xs text-slate-400">~</span>
                <input
                  type="text"
                  value={endText}
                  placeholder="dd/MM/yyyy"
                  aria-label="End date"
                  onFocus={() => setPickingEnd(true)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEndText(val);
                    setDraftEnd(parseDisplayDate(val));
                  }}
                  className={`h-11 w-[46%] min-w-0 border-0 border-b-2 bg-transparent text-center font-mono text-xs text-[#18243a] outline-none tabular-nums ${
                    pickingEnd ? 'border-[#16675b]' : 'border-transparent'
                  }`}
                />
              </div>

              <div className="flex items-center justify-between px-3 py-2.5">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() =>
                    setMonthCursor(
                      (prev) => new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() - 1, 1)),
                    )
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-sm font-semibold text-[#18243a]">{monthLabel}</span>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() =>
                    setMonthCursor(
                      (prev) => new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() + 1, 1)),
                    )
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-7 px-3 pb-3 text-center">
                {WEEKDAYS.map((day) => (
                  <span key={day} className="py-1.5 text-[11px] font-medium text-slate-400">
                    {day}
                  </span>
                ))}
                {calendarDays.map((cell) => {
                  const isEdge = cell.iso === draftStart || cell.iso === draftEnd;
                  const inRange =
                    Boolean(draftStart && draftEnd) && cell.iso > draftStart && cell.iso < draftEnd;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => handlePickDay(cell.iso)}
                      className={`h-8 text-xs font-medium tabular-nums transition-colors ${
                        isEdge
                          ? 'rounded-md bg-[#16675b] text-white'
                          : inRange
                            ? 'bg-[#e6f3f0] text-[#115249]'
                            : cell.outside
                              ? 'rounded-md text-slate-300 hover:bg-slate-100'
                              : 'rounded-md text-slate-700 hover:bg-slate-100'
                      } ${cell.isToday && !isEdge ? 'ring-1 ring-inset ring-[#16675b]/50' : ''}`}
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-3 py-2.5">
                <button
                  type="button"
                  onClick={handleClear}
                  className="rounded-md px-3 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={!canApply}
                  onClick={handleApply}
                  className="rounded-md bg-[#16675b] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#115249] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
