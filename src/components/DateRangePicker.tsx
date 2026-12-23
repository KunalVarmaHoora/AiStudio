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
        className={`flex h-[46px] w-[310px] max-w-full items-center justify-between gap-3 bg-white px-3 text-[15px] font-normal text-[#777] border ${
          open
            ? 'rounded-t-[8px] rounded-b-none border-[#409eff]'
            : 'rounded-[8px] border-[#ddd] hover:border-[#bbb]'
        }`}
      >
        <span className={`truncate whitespace-nowrap tabular-nums ${from ? 'text-[#333]' : 'text-[#777]'}`}>
          {from ? `${formatDisplayDate(from)} ~ ${formatDisplayDate(to)}` : 'Select Date Range'}
        </span>
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          className="shrink-0"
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
          className="absolute left-0 top-full z-50 w-[432px] max-w-[calc(100vw-2rem)] border border-[#e2e2e2] bg-white text-[16px] text-[#333] shadow-[0_4px_14px_rgba(0,0,0,0.07)]"
        >
          <div className="flex flex-col sm:flex-row sm:items-stretch">
            <div className="flex flex-row flex-wrap border-b border-[#e6e6e6] py-1.5 sm:w-[112px] sm:shrink-0 sm:flex-col sm:flex-nowrap sm:border-b-0 sm:border-r">
              {DATE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handlePreset(preset.getRange)}
                  className="whitespace-nowrap bg-white px-2 py-[9px] text-left text-[15px] text-[#2685c7] hover:bg-[#eaf5ff]"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="min-w-0 flex-1 bg-white">
              <div className="flex h-[50px] items-center justify-between border-b border-[#eee]">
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
                  className={`h-[50px] w-[46%] min-w-0 rounded-none border-0 bg-transparent px-1 text-center text-[14px] text-[#333] outline-none tabular-nums ${
                    !pickingEnd ? 'border-b-2 border-[#409eff]' : ''
                  }`}
                />
                <span className="text-[#555]">~</span>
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
                  className={`h-[50px] w-[46%] min-w-0 rounded-none border-0 bg-transparent px-1 text-center text-[14px] text-[#333] outline-none tabular-nums ${
                    pickingEnd ? 'border-b-2 border-[#409eff]' : ''
                  }`}
                />
              </div>

              <div className="flex h-[55px] items-center justify-between px-[14px] py-2 text-[14px]">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() =>
                    setMonthCursor(
                      (prev) => new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() - 1, 1)),
                    )
                  }
                  className="border-0 bg-transparent px-2 py-1 text-[20px] text-[#555] hover:bg-[#eef7ff]"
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
                  className="border-0 bg-transparent px-2 py-1 text-[20px] text-[#555] hover:bg-[#eef7ff]"
                >
                  ›
                </button>
              </div>

              <div className="grid grid-cols-7 px-[18px] pb-[15px] text-center">
                {WEEKDAYS.map((day) => (
                  <small key={day} className="py-[7px] text-[14px] text-[#888]">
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
                      className={`h-[40px] border p-0 text-[16px] tabular-nums hover:bg-[#eef7ff] ${
                        isEdge
                          ? 'rounded-[7px] border-transparent bg-[#e4f2fc] text-[#2385cb]'
                          : inRange
                            ? 'rounded-none border-transparent bg-[#eaf5ff] text-[#333]'
                            : cell.outside
                              ? 'rounded-[7px] border-transparent bg-white text-[#999]'
                              : 'rounded-[7px] border-transparent bg-white text-[#333]'
                      } ${cell.isToday && !isEdge ? '!border-[#409eff]' : ''}`}
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>

              <div className="flex h-[52px] items-center justify-end gap-2 border-t border-[#eee] px-[5px] py-2">
                <button
                  type="button"
                  onClick={handleClear}
                  className="rounded-[8px] border-0 bg-transparent px-3 py-2 text-[12px] text-[#888] hover:bg-[#f5f5f5]"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={!canApply}
                  onClick={handleApply}
                  className="rounded-[8px] border-0 bg-[#409eff] px-3 py-2 text-[16px] text-white disabled:cursor-not-allowed disabled:opacity-[0.32]"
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
