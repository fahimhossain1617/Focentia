export default function AdminLoading() {
  return (
    <div
      className="space-y-6 animate-pulse select-none py-1"
      role="status"
      aria-live="polite"
      aria-label="Loading admin section..."
    >
      {/* Title & subtitle skeleton */}
      <div className="space-y-2">
        <div className="h-7 w-48 bg-[var(--secondary-soft)] rounded-xl" />
        <div className="h-4 w-72 max-w-[85%] bg-[var(--surface-muted)] rounded-lg" />
      </div>

      {/* KPI Stats Grid skeleton */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-3 w-20 bg-[var(--surface-muted)] rounded" />
              <div className="w-8 h-8 rounded-xl bg-[var(--surface-muted)]" />
            </div>
            <div className="h-6 w-24 bg-[var(--secondary-soft)] rounded-lg" />
            <div className="h-2.5 w-16 bg-[var(--surface-muted)] rounded" />
          </div>
        ))}
      </div>

      {/* Main Panel Content Skeleton */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
          <div className="h-5 w-36 bg-[var(--secondary-soft)] rounded-lg" />
          <div className="h-8 w-24 bg-[var(--surface-muted)] rounded-xl" />
        </div>
        <div className="space-y-2.5 pt-2">
          {[1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-11 w-full bg-[var(--surface-muted)] rounded-xl border border-[var(--border)]"
            />
          ))}
        </div>
      </div>
    </div>
  );
}

