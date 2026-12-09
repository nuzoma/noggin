import { ArrowLeft, Eye, Lock } from 'lucide-react';
import type { GameUnderwayInfo } from '../lib/api';

interface GameUnderwayViewProps {
  info: GameUnderwayInfo;
  onTryAnotherCode: () => void;
  onExitHome: () => void;
  onRetryCheck?: () => void;
  onWatchLive?: () => void;
  rechecking?: boolean;
}

export function GameUnderwayView({
  info,
  onTryAnotherCode,
  onExitHome,
  onRetryCheck,
  onWatchLive,
  rechecking = false,
}: GameUnderwayViewProps) {
  const isFinished = info.roomStatus === 'finished';
  const totalQ = Math.max(0, info.totalQuestions);
  const currentQ = totalQ > 0 ? Math.min(totalQ, Math.max(1, info.currentQuestionNumber)) : 1;
  const progressPct = isFinished
    ? 100
    : totalQ === 0
      ? 0
      : Math.round((currentQ / totalQ) * 100);

  const statusTag = isFinished ? 'Round wrapped' : 'Live · Underway';

  const headline = isFinished
    ? 'This round just wrapped.'
    : 'This round is already rolling.';

  const description = isFinished
    ? 'Final scores are on the board. Watch the scoreboard or jump in when the host opens the next round.'
    : 'Everyone else is already answering — jump onto the sidelines to watch live and cheer for a player.';

  return (
    <div className="min-h-screen bg-gate text-text flex flex-col">
      <header className="max-w-lg w-full mx-auto px-6 py-6 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onExitHome}
          className="font-display font-bold text-xl tracking-tight text-text hover:text-accent transition-colors cursor-pointer"
        >
          noggin<span className="text-accent">.</span>
        </button>
        <span className="font-mono text-xs text-muted tabular-nums">
          Room {info.code}
        </span>
      </header>

      <main className="flex-1 max-w-lg w-full mx-auto px-6 pb-12 pt-4 flex flex-col justify-center">
        <div className="bg-surface rounded-3xl border border-border overflow-hidden">
          <div className="h-1.5 w-full bg-accent-grad" aria-hidden="true" />

          <div className="p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-accent">
                {isFinished && <Lock className="w-3.5 h-3.5 shrink-0" />}
                <span>{statusTag}</span>
              </span>

              <span className="text-xs text-faint truncate max-w-[180px]">
                {info.roomTitle}
              </span>
            </div>

            <div className="space-y-2">
              <h1 className="font-display font-semibold text-[28px] sm:text-[32px] tracking-tight text-text leading-[1.12] text-balance">
                {headline}
              </h1>
              <p className="text-sm sm:text-base text-muted leading-relaxed">
                {description}
              </p>
            </div>

            <div className="rounded-2xl bg-surface-2 border border-border p-4 space-y-3">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="font-medium text-text tabular-nums">
                  {isFinished
                    ? 'Final podium'
                    : totalQ > 0
                      ? `Question ${currentQ} of ${totalQ}`
                      : 'Question in progress'}
                </span>
                <span className="font-mono text-muted tabular-nums">
                  {info.playersCount} {info.playersCount === 1 ? 'player' : 'players'} in
                </span>
              </div>

              <div className="w-full h-1.5 rounded-full bg-surface overflow-hidden">
                <div
                  className="h-full bg-progress-grad rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(12, progressPct)}%` }}
                />
              </div>
            </div>

            <div className="space-y-3 pt-1">
              {onWatchLive && (
                <button
                  type="button"
                  onClick={onWatchLive}
                  className="btn-primary w-full h-[52px] text-base px-5 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Eye className="w-4 h-4 shrink-0" />
                  <span>Watch &amp; cheer instead</span>
                </button>
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                {onRetryCheck ? (
                  <button
                    type="button"
                    disabled={rechecking}
                    onClick={onRetryCheck}
                    className={`${onWatchLive ? 'btn-secondary' : 'btn-primary'} flex-1 h-[48px] text-sm px-5 cursor-pointer`}
                  >
                    {rechecking ? 'Checking…' : 'Check again'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onTryAnotherCode}
                    className={`${onWatchLive ? 'btn-secondary' : 'btn-primary'} flex-1 h-[48px] text-sm px-5 cursor-pointer`}
                  >
                    Try another code
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRetryCheck ? onTryAnotherCode : onExitHome}
                  className="btn-secondary flex-1 h-[48px] text-sm px-5 inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {!onRetryCheck && <ArrowLeft className="w-4 h-4 shrink-0" />}
                  <span>{onRetryCheck ? 'Try another code' : 'Back to home'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
