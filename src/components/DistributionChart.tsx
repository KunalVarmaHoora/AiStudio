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
    <section className="rounded-[12px] border border-[#e1e6ee] bg-white p-[18px]">
      <div className="mb-[14px] flex items-center justify-between gap-2">
        <h3 className="m-0 text-[15px] font-semibold text-[#18243a]">{title}</h3>
        {activeValue && onSelect && (
          <button
            type="button"
            onClick={() => onSelect('')}
            className="whitespace-nowrap text-[12px] text-[#16675b] hover:underline"
          >
            Clear
          </button>
        )}
      </div>

      {entries.length === 0 ? (
        <p className="text-[12px] text-[#64748b]">No records</p>
      ) : (
        <div>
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
                className={`block w-full border-0 bg-transparent p-0 text-left ${
                  interactive ? 'cursor-pointer' : 'cursor-default'
                }`}
              >
                <div className="flex justify-between gap-2 text-[12px]">
                  <span
                    className={`truncate ${
                      isSelected ? 'font-semibold text-[#16675b]' : 'text-[#18243a]'
                    }`}
                    title={label}
                  >
                    {label}
                  </span>
                  <b className="shrink-0 tabular-nums">{count}</b>
                </div>
                <div className="mt-[5px] mb-[13px] h-[7px] w-full overflow-hidden rounded-[6px] bg-[#e8edf3]">
                  <i
                    className={`block h-full rounded-[6px] ${
                      isSelected ? 'bg-[#16675b]' : 'bg-[#238b7b]'
                    }`}
                    style={{ width: `${pct}%` }}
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
