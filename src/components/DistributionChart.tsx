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
    <section className="ant-card overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-[#f0f0f0] px-5 py-3.5">
        <h3 className="m-0 text-[15px] font-semibold text-black/[0.88]">{title}</h3>
        {activeValue && onSelect && (
          <button
            type="button"
            onClick={() => onSelect('')}
            className="whitespace-nowrap text-[12px] font-medium text-[#1677ff] hover:text-[#4096ff]"
          >
            Clear
          </button>
        )}
      </div>

      <div className="px-5 py-4">
        {entries.length === 0 ? (
          <p className="py-4 text-center text-[13px] text-black/[0.45]">No records</p>
        ) : (
          <div className="space-y-3.5">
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
                  className={`block w-full rounded-[6px] border-0 p-0 text-left transition-colors ${
                    interactive ? 'cursor-pointer hover:bg-[#fafafa]' : 'cursor-default'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <span
                      className={`truncate ${
                        isSelected ? 'font-semibold text-[#1677ff]' : 'text-black/[0.78]'
                      }`}
                      title={label}
                    >
                      {label}
                    </span>
                    <span className="shrink-0 font-semibold text-black/[0.88] tabular-nums">
                      {count}
                    </span>
                  </div>
                  <div className="mt-1.5 h-[8px] w-full overflow-hidden rounded-full bg-[#f5f5f5]">
                    <div
                      className={`h-full rounded-full transition-colors ${
                        isSelected ? 'bg-[#0958d9]' : 'bg-[#1677ff]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
