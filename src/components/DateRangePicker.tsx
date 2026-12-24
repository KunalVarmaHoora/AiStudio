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
        className={`ant-control flex w-[270px] max-w-full items-center justify-between gap-2.5 px-3 text-[13px] font-normal ${
          open ? 'border-[#1677ff] shadow-[0_0_0_2px_rgba(5,145,255,0.12)]' : ''
        }`}
      >
        <span className={`truncate whitespace-nowrap tabular-nums ${from ? 'text-black/[0.88]' : 'text-black/[0.35]'}`}>
          {from ? `${formatDisplayDate(from)} ~ ${formatDisplayDate(to)}` : 'Select Date Range'}
        </span>
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          className="shrink-0 text-black/[0.35]"
          aria-hidden="true"
        >
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M7 3v5m10-5v5M3 10h18M7 14h3m4 0h3m-10 4h3m4 0h3" />
        </svg>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Date range picker"
          className="absolute left-0 top-[calc(100%+4px)] z-50 w-[430px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-[8px] border border-[#f0f0f0] bg-white text-[14px] text-black/[0.88] shadow-[0_6px_16px_0_rgba(0,0,0,0.08),0_3px_6px_-4px_rgba(0,0,0,0.12),0_9px_28px_8px_rgba(0,0,0,0.05)] max-sm:fixed max-sm:left-4 max-sm:right-4 max-sm:top-1/2 max-sm:w-auto max-sm:-translate-y-1/2"
        >
          <div className="flex flex-col sm:flex-row sm:items-stretch">
            <div className="flex flex-row flex-wrap border-b border-[#f0f0f0] py-2 sm:w-[116px] sm:shrink-0 sm:flex-col sm:flex-nowrap sm:border-b-0 sm:border-r">
              {DATE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handlePreset(preset.getRange)}
                  className="whitespace-nowrap px-3 py-2 text-left text-[13px] text-[#1677ff] transition-colors hover:bg-[#e6f4ff]"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="min-w-0 flex-1 bg-white">
              <div className="flex h-[46px] items-center justify-between border-b border-[#f0f0f0] px-1">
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
                  className={`h-[46px] w-[46%] min-w-0 border-0 border-b-2 bg-transparent px-1 text-center text-[13px] text-black/[0.88] outline-none tabular-nums ${
                    !pickingEnd ? 'border-[#1677ff]' : 'border-transparent'
                  }`}
                />
                <span className="text-black/[0.45]">~</span>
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
                  className={`h-[46px] w-[46%] min-w-0 border-0 border-b-2 bg-transparent px-1 text-center text-[13px] text-black/[0.88] outline-none tabular-nums ${
                    pickingEnd ? 'border-[#1677ff]' : 'border-transparent'
                  }`}
                />
              </div>

              <div className="flex h-[44px] items-center justify-between px-3 text-[14px] font-semibold">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() =>
                    setMonthCursor(
                      (prev) => new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() - 1, 1)),
                    )
                  }
                  className="rounded-[4px] px-2 py-0.5 text-[18px] font-normal text-black/[0.45] hover:bg-[#f5f5f5] hover:text-black/[0.88]"
                >
                  ‹
                </button>
                <span>{monthLabel}</span>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() =>
                    setMonthCursor(
                      (prev) => new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() + 1, 1)),
                    )
                  }
                  className="rounded-[4px] px-2 py-0.5 text-[18px] font-normal text-black/[0.45] hover:bg-[#f5f5f5] hover:text-black/[0.88]"
                >
                  ›
                </button>
              </div>

              <div className="grid grid-cols-7 px-3 pb-3 text-center">
                {WEEKDAYS.map((day) => (
                  <small key={day} className="py-1.5 text-[12px] text-black/[0.45]">
                    {day}
                  </small>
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
                      className={`h-[32px] text-[13px] tabular-nums transition-colors ${
                        isEdge
                          ? 'rounded-[4px] bg-[#1677ff] text-white'
                          : inRange
                            ? 'bg-[#e6f4ff] text-black/[0.88]'
                            : cell.outside
                              ? 'rounded-[4px] text-black/[0.25] hover:bg-[#f5f5f5]'
                              : 'rounded-[4px] text-black/[0.88] hover:bg-[#f5f5f5]'
                      } ${cell.isToday && !isEdge ? 'ring-1 ring-inset ring-[#1677ff]' : ''}`}
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#f0f0f0] px-3 py-2.5">
                <button
                  type="button"
                  onClick={handleClear}
                  className="rounded-[6px] px-3 py-1 text-[13px] text-black/[0.55] hover:bg-[#f5f5f5] hover:text-black/[0.88]"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={!canApply}
                  onClick={handleApply}
                  className="rounded-[6px] bg-[#1677ff] px-3.5 py-1 text-[13px] font-medium text-white transition-colors hover:bg-[#4096ff] disabled:cursor-not-allowed disabled:bg-black/[0.04] disabled:text-black/[0.25]"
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
