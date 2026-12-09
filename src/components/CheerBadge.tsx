import type { ActiveCheerBurst } from '../lib/useCheerFeed';

interface CheerBadgeProps {
  burst?: ActiveCheerBurst;
  compact?: boolean;
}

export function CheerBadge({ burst, compact = false }: CheerBadgeProps) {
  if (!burst) return null;
  return (
    <span
      key={burst.lastCheerAt}
      className="inline-flex items-center gap-1 rounded-lg bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent whitespace-nowrap shrink-0 tabular-nums animate-bounce"
      aria-label={`Cheered by ${burst.lastSpectator}`}
    >
      <span aria-hidden="true">👏</span>
      {!compact && <span className="max-w-[96px] truncate">{burst.lastSpectator}</span>}
      {burst.count > 1 && <span>×{burst.count}</span>}
    </span>
  );
}
