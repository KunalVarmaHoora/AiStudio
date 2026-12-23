interface DistributionChartProps {
  title: string;
  rows: string[][];
  getKey: (row: string[]) => string;
  activeValue?: string;
  onSelect?: (value: string) => void;
}

export function DistributionChart({
  title,
  rows,
  getKey,
  activeValue,
  onSelect,
}: DistributionChartProps) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = getKey(row) || 'Unspecified';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxValue = Math.max(1, ...counts.values());

  return (
    <section className="rounded-xl border border-slate-200/90 bg-white p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#18243a]">{title}</h3>
        {activeValue && onSelect && (
          <button
            type="button"
            onClick={() => onSelect('')}
            className="whitespace-nowrap text-xs font-medium text-[#16675b] hover:underline"
          >
            Clear
          </button>
        )}
      </div>

      {entries.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">No records match the current filters.</p>
      ) : (
        <div className="mt-4 space-y-3">
          {entries.map(([label, count]) => {
            const pct = (100 * count) / maxValue;
            const isSelected = Boolean(activeValue && activeValue === label);
            const interactive = Boolean(onSelect && label !== 'Unspecified');
            return (
              <button
                key={label}
                type="button"
                disabled={!interactive}
                onClick={() => interactive && onSelect?.(isSelected ? '' : label)}
                className={`group block w-full rounded-md text-left transition-colors ${
                  interactive ? 'cursor-pointer hover:bg-slate-50' : 'cursor-default'
                } ${isSelected ? 'bg-[#edf7f5] px-2 py-1.5 -mx-2' : ''}`}
              >
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span
                    className={`truncate ${
                      isSelected
                        ? 'font-semibold text-[#115249]'
                        : 'text-slate-600 group-hover:text-[#18243a]'
                    }`}
                    title={label}
                  >
                    {label}
                  </span>
                  <span className="shrink-0 font-mono font-semibold text-[#18243a] tabular-nums">
                    {count}
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-opacity ${
                      isSelected ? 'bg-[#115249]' : 'bg-[#238b7b]'
                    }`}
                    style={{ width: `${Math.max(pct, 4)}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
