import type { LeaderboardEntry } from '../shared/types';

export function MascotIllustration({ className = 'w-24 h-24' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 180 160"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M84 36C80 28 89 22 93 29C96 34 102 25 106 31C109 36 105 42 100 43"
        stroke="var(--accent)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M36 68C22 72 19 88 30 96C38 102 49 97 53 93"
        stroke="var(--text)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M144 68C158 72 161 88 150 96C142 102 131 97 127 93"
        stroke="var(--text)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M72 114V142M72 142H62M108 114V142M108 142H118"
        stroke="var(--text)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M34 56H146C146 89.1371 120.928 116 90 116C59.0721 116 34 89.1371 34 56Z"
        fill="var(--accent-soft)"
        stroke="var(--text)"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M66 74C68 79 74 79 76 74"
        stroke="var(--text)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M104 74C106 79 112 79 114 74"
        stroke="var(--text)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M84 86C86.5 91 93.5 91 96 86"
        stroke="var(--text)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function SegmentedProgress({
  total,
  currentIndex,
}: {
  total: number;
  currentIndex: number;
}) {
  const safeTotal = Math.max(1, total);
  const pct = Math.min(100, Math.round(((currentIndex + 1) / safeTotal) * 100));
  return (
    <div
      className="w-full h-1 rounded-full bg-surface-2 overflow-hidden"
      role="progressbar"
      aria-valuemin={1}
      aria-valuemax={safeTotal}
      aria-valuenow={Math.min(safeTotal, currentIndex + 1)}
      aria-label={`Question ${currentIndex + 1} of ${safeTotal}`}
    >
      <div
        className="h-full bg-progress-grad rounded-full transition-all duration-300"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function CountdownTimer({
  remainingSec,
  label,
  size = 'md',
}: {
  remainingSec: number;
  label: string;
  size?: 'md' | 'lg';
}) {
  const stateClass =
    remainingSec < 5 ? 'timer--critical' : remainingSec < 10 ? 'timer--low' : '';
  return (
    <span
      className={`timer font-mono tabular-nums inline-flex items-baseline justify-end shrink-0 ${stateClass} ${
        size === 'lg'
          ? 'text-3xl sm:text-[44px] leading-none'
          : 'text-xl sm:text-2xl leading-none'
      }`}
    >
      {label}
    </span>
  );
}

export function PodiumDisplay({
  entries,
  large = false,
}: {
  entries: LeaderboardEntry[];
  large?: boolean;
}) {
  const first = entries[0];
  const second = entries[1];
  const third = entries[2];

  const slots = [
    { entry: second, rankLabel: '2', medalClass: 'medal--silver border-border', height: large ? 'h-36' : 'h-24' },
    { entry: first, rankLabel: '1', medalClass: 'medal--gold', height: large ? 'h-48' : 'h-32' },
    { entry: third, rankLabel: '3', medalClass: 'medal--bronze border-border', height: large ? 'h-28' : 'h-20' },
  ];

  return (
    <div className="grid grid-cols-3 items-end gap-3 sm:gap-5 max-w-2xl w-full mx-auto pt-2">
      {slots.map(({ entry, rankLabel, medalClass, height }) => (
        <div key={rankLabel} className="flex flex-col items-center text-center min-w-0 w-full">
          {entry ? (
            <>
              <div className="mb-2.5 px-1 w-full min-w-0">
                <p
                  className={`font-display font-semibold text-text truncate ${
                    large ? 'text-lg sm:text-xl' : 'text-sm sm:text-base'
                  }`}
                >
                  {entry.name}
                </p>
                <p
                  className={`font-mono font-medium tabular-nums text-muted ${
                    large ? 'text-sm sm:text-base' : 'text-xs sm:text-sm'
                  }`}
                >
                  {entry.score}
                </p>
              </div>
              <div
                className={`w-full ${height} ${medalClass} rounded-t-2xl border flex flex-col items-center justify-center p-3`}
              >
                <span
                  className={`font-mono font-bold tabular-nums ${
                    large ? 'text-2xl sm:text-4xl leading-none' : 'text-lg sm:text-2xl'
                  }`}
                >
                  {rankLabel}
                </span>
              </div>
            </>
          ) : (
            <div
              className={`w-full ${height} bg-surface-2 rounded-t-2xl border border-border flex items-center justify-center`}
            >
              <span className="font-mono font-semibold text-faint text-lg tabular-nums">
                {rankLabel}
              </span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
