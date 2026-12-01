import { useCallback, useRef, useState } from 'react';
import { Check, PauseCircle, Users } from 'lucide-react';
import type { RoomStatus, ScreenRoomView, WSServerMessage } from '../shared/types';
import { playFanfare, playReveal } from '../lib/sound';
import { getShareUrlInfo } from '../lib/shareUrl';
import { useCountdown } from '../lib/useCountdown';
import { useRoomSocket } from '../lib/useRoomSocket';
import { ConfettiBurst } from './ConfettiBurst';
import {
  CountdownTimer,
  MascotIllustration,
  PodiumDisplay,
  SegmentedProgress,
} from './QuizGraphics';

interface ScreenViewProps {
  code: string;
  onExitHome: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

function formatNameList(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

function getScreenStateClass(status: RoomStatus): string {
  return status === 'finished' ? 'bg-podium' : '';
}

export function ScreenView({ code, onExitHome }: ScreenViewProps) {
  const normalizedCode = code.toUpperCase();
  const [view, setView] = useState<ScreenRoomView | null>(null);
  const [closedMsg, setClosedMsg] = useState<string | null>(null);
  const prevStatusRef = useRef<string | null>(null);

  const handleWSMessage = useCallback((msg: WSServerMessage) => {
    if (msg.type === 'screen:state') {
      setView(msg.payload);
      if (prevStatusRef.current !== msg.payload.status) {
        if (msg.payload.status === 'reveal') playReveal(true);
        if (msg.payload.status === 'finished') playFanfare();
        prevStatusRef.current = msg.payload.status;
      }
    } else if (msg.type === 'room:closed') {
      setClosedMsg(msg.message);
    }
  }, []);

  const { status: wsStatus } = useRoomSocket({
    authMessage: { type: 'auth:screen', code: normalizedCode },
    onMessage: handleWSMessage,
  });

  const countdown = useCountdown({
    questionStartedAt: view?.questionStartedAt ?? null,
    timeLimitSec: view?.currentQuestion?.timeLimitSec ?? 20,
    serverNow: view?.serverNow ?? Date.now(),
    isPaused: view?.isPaused ?? false,
    pausedRemainingMs: view?.pausedRemainingMs ?? null,
    active: view?.status === 'question',
  });

  if (closedMsg) {
    return (
      <div className="min-h-screen cast-mode flex items-center justify-center p-6">
        <div className="bg-surface rounded-3xl border border-border max-w-md w-full p-8 text-center space-y-5">
          <MascotIllustration className="w-28 h-28 mx-auto" />
          <h1 className="font-display font-extrabold text-2xl text-text">
            This room&apos;s closed.
          </h1>
          <p className="text-sm text-muted">{closedMsg}</p>
          <button
            type="button"
            onClick={onExitHome}
            className="btn-primary w-full h-12 text-sm cursor-pointer"
          >
            Back to home
          </button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="min-h-screen cast-mode flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <MascotIllustration className="w-28 h-28 mx-auto" />
          <p className="font-display font-bold text-xl text-text">
            Connecting TV screen for Room {normalizedCode}…
          </p>
        </div>
      </div>
    );
  }

  const winningIndices = (() => {
    if (!view.currentQuestion) return [];
    if (
      Array.isArray(view.currentQuestion.winningIndices) &&
      view.currentQuestion.winningIndices.length > 0
    ) {
      return view.currentQuestion.winningIndices;
    }
    if (
      view.currentQuestion.scoring !== 'majority' &&
      view.currentQuestion.correctIndex !== undefined
    ) {
      return [view.currentQuestion.correctIndex];
    }
    return [];
  })();

  const isMajority = view.currentQuestion?.scoring === 'majority';
  const winningBannerText =
    view.currentQuestion && winningIndices.length > 0
      ? winningIndices
          .map((idx) => `${OPTION_LETTERS[idx]}. ${view.currentQuestion?.options[idx] ?? ''}`)
          .join(' / ')
      : '';

  const teamAPlayers = view.players.filter((p) => p.team === 'A');
  const teamBPlayers = view.players.filter((p) => p.team === 'B');
  const teamLabelA = view.teamAName || 'Team 1';
  const teamLabelB = view.teamBName || 'Team 2';

  const teamLeader = view.teamScores[0];
  const teamTrailer = view.teamScores[1];
  const isTeamTie =
    view.playMode === 'team' &&
    teamLeader !== undefined &&
    teamTrailer !== undefined &&
    teamLeader.average === teamTrailer.average;

  const topScore = view.leaderboard[0]?.score ?? 0;
  const topWinners =
    view.leaderboard.length > 0
      ? view.leaderboard.filter((entry) => entry.score === topScore)
      : [];

  const finishedSubtitle = (() => {
    if (view.leaderboard.length === 0) return 'No players finished this round.';
    if (view.leaderboard.length === 1) {
      return `Solo round. ${view.leaderboard[0].name} scored ${view.leaderboard[0].score} — invite some players next time.`;
    }
    if (topWinners.length > 1) {
      const names = formatNameList(topWinners.map((w) => w.name));
      return `It's a tie! ${names} ${topWinners.length === 2 ? 'both' : 'all'} finished on ${topScore}.`;
    }
    return `Here's how this round finished. ${topWinners[0].name} takes it with ${topScore} pts.`;
  })();

  return (
    <div className={`min-h-screen cast-mode flex flex-col ${getScreenStateClass(view.status)}`}>
      {/* Quiet TV Screen Header */}
      <header className="w-full border-b border-border bg-surface">
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between gap-6">
          <div className="flex items-center gap-4 min-w-0">
            <span className="font-display font-bold text-lg tracking-tight text-text whitespace-nowrap shrink-0">
              noggin
            </span>
            <span className="field-label font-mono whitespace-nowrap shrink-0">
              TV Screen · {view.code}
            </span>
            {view.title && (
              <span className="text-sm text-muted truncate">· {view.title}</span>
            )}
          </div>
          {wsStatus === 'reconnecting' && (
            <span className="text-xs font-medium text-warning">Hold on — reconnecting…</span>
          )}
        </div>
      </header>

      {/* SETUP / LOBBY */}
      {(view.status === 'setup' || view.status === 'lobby') && (
        <main className="flex-1 flex flex-col">
          <section className="border-b border-border bg-surface pt-10 pb-8 px-6">
            <div className="max-w-5xl mx-auto text-center space-y-5">
              <p className="text-base text-muted break-words">
                Share this with everyone · Join on your phone at{' '}
                <span className="font-mono text-text break-all">
                  {getShareUrlInfo().effectiveHost}
                </span>
              </p>
              <div className="inline-block">
                <span className="room-code inline-block text-6xl sm:text-8xl px-12 py-6 leading-none tabular-nums">
                  {view.code}
                </span>
              </div>
              <p className="text-base text-muted tabular-nums">
                {view.status === 'setup'
                  ? 'Host is setting up the round…'
                  : view.players.length === 0
                    ? 'Nobody yet. Share the code.'
                    : `${view.players.length} ${view.players.length === 1 ? 'player' : 'players'} in`}
              </p>
            </div>
          </section>

          <div className="max-w-5xl w-full mx-auto px-6 py-10 flex-1">
            {view.players.length === 0 ? (
              <div className="bg-surface rounded-2xl border border-border p-12 text-center space-y-3">
                <MascotIllustration className="w-32 h-32 mx-auto" />
                <h1 className="font-display font-semibold text-2xl sm:text-3xl text-text">
                  Nobody yet. Share the code.
                </h1>
                <p className="text-base text-muted">
                  Enter code <span className="font-mono font-semibold text-text">{view.code}</span>{' '}
                  on your phone to hop in.
                </p>
              </div>
            ) : view.playMode === 'team' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {[
                  { label: teamLabelA, members: teamAPlayers },
                  { label: teamLabelB, members: teamBPlayers },
                ].map((group) => (
                  <div key={group.label} className="space-y-3">
                    <h2 className="font-display font-semibold text-xl text-text tabular-nums">
                      {group.label} · {group.members.length}
                    </h2>
                    <div className="divide-y divide-border border border-border rounded-2xl bg-surface overflow-hidden">
                      {group.members.length === 0 ? (
                        <p className="px-5 py-4 text-base text-faint">Waiting for players…</p>
                      ) : (
                        group.members.map((p) => (
                          <div key={p.id} className="px-5 py-3.5">
                            <p className="font-display font-medium text-lg text-text truncate">
                              {p.name}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                <h2 className="field-label flex items-center gap-2 tabular-nums">
                  <Users className="w-4 h-4 text-muted" />
                  Players · {view.players.length}
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {view.players.map((p) => (
                    <div
                      key={p.id}
                      className="bg-surface rounded-2xl border border-border px-5 py-4"
                    >
                      <p className="font-display font-medium text-lg text-text truncate">{p.name}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </main>
      )}

      {/* QUESTION */}
      {view.status === 'question' && view.currentQuestion && (
        <main className="flex-1 flex flex-col">
          <section className="border-b border-border bg-surface pt-8 pb-6 px-6">
            <div className="max-w-5xl mx-auto space-y-5">
              <SegmentedProgress
                total={view.totalQuestions}
                currentIndex={view.currentQuestionIndex}
              />
              <div className="flex flex-col sm:flex-row items-center justify-between gap-6">
                <div>
                  <p className="field-label font-mono tabular-nums">
                    Question {view.currentQuestionIndex + 1} of {view.totalQuestions}
                  </p>
                  <h1 className="font-display font-semibold text-3xl sm:text-5xl text-text mt-2 leading-tight text-balance">
                    {view.currentQuestion.prompt}
                  </h1>
                </div>
                <CountdownTimer
                  remainingSec={countdown.remainingSec}
                  label={countdown.formatted}
                  size="lg"
                />
              </div>
            </div>
          </section>

          <div className="max-w-5xl w-full mx-auto px-6 py-8 space-y-6 flex-1">
            {view.isPaused && (
              <div className="rounded-2xl bg-surface border border-border px-5 py-3 flex items-center justify-center gap-2 font-medium text-base text-text">
                <PauseCircle className="w-5 h-5 text-muted" />
                Round paused — waiting for host
              </div>
            )}

            <div className="flex items-center justify-between gap-4 bg-surface rounded-2xl border border-border px-6 py-4">
              <span className="font-medium text-lg text-text tabular-nums">
                Answered · {view.answeredCount} of {view.players.length}
              </span>
              <div className="flex-1 max-w-sm h-2 rounded-full bg-surface-2 overflow-hidden">
                <div
                  className="h-full bg-text transition-all duration-200"
                  style={{
                    width: `${view.players.length > 0 ? Math.round((view.answeredCount / view.players.length) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {view.currentQuestion.options.map((opt, idx) => (
                <div
                  key={idx}
                  className="bg-surface rounded-2xl border border-border px-6 py-5 flex items-center gap-4"
                >
                  <span className="w-10 h-10 rounded-full bg-surface-2 border border-border text-muted flex items-center justify-center font-display font-semibold text-base shrink-0">
                    {OPTION_LETTERS[idx]}
                  </span>
                  <span className="font-display font-medium text-2xl sm:text-3xl text-text leading-snug">
                    {opt}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </main>
      )}

      {/* REVEAL */}
      {view.status === 'reveal' && view.currentQuestion && (
        <main className="flex-1 flex flex-col">
          <section className="border-b border-border bg-surface pt-8 pb-6 px-6">
            <div className="max-w-5xl mx-auto space-y-3">
              <SegmentedProgress
                total={view.totalQuestions}
                currentIndex={view.currentQuestionIndex}
              />
              <p className="field-label font-mono tabular-nums">
                Question {view.currentQuestionIndex + 1} of {view.totalQuestions}
              </p>
              <h1 className="font-display font-semibold text-3xl sm:text-4xl text-text leading-tight text-balance">
                {view.currentQuestion.prompt}
              </h1>
              <div className="inline-flex items-center gap-2 rounded-[14px] bg-surface border border-success px-4 py-2 text-base sm:text-lg font-medium text-success">
                <Check className="w-5 h-5 stroke-[2] shrink-0" />
                <span>
                  {winningBannerText
                    ? `${isMajority ? 'Most picked:' : 'The answer was:'} ${winningBannerText}`
                    : 'No votes were cast.'}
                </span>
              </div>
            </div>
          </section>

          {view.playMode === 'team' ? (
            <div className="max-w-5xl w-full mx-auto px-6 py-8 space-y-6 flex-1">
              <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                <div className="px-6 py-4 border-b border-border">
                  <h2 className="field-label">Leaderboard</h2>
                </div>
                <div>
                  {view.leaderboard.slice(0, 5).map((entry) => (
                    <div
                      key={entry.id}
                      className="lb-row px-6 py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-xs text-faint w-6 tabular-nums shrink-0">
                          {entry.rank}.
                        </span>
                        <span className="font-medium text-lg text-text truncate">{entry.name}</span>
                      </div>
                      <span className="font-mono font-semibold text-lg text-text tabular-nums shrink-0">
                        {entry.score}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {view.teamScores.length > 0 && (
                <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                  <div className="px-6 py-4 border-b border-border">
                    <h2 className="field-label">Team score</h2>
                  </div>
                  <div className="divide-y divide-border">
                    {view.teamScores.map((team) => (
                      <div
                        key={team.team}
                        className="px-6 py-4 flex items-center justify-between gap-4"
                      >
                        <span className="font-medium text-xl text-text truncate">{team.name}</span>
                        <span className="text-lg font-normal text-muted tabular-nums whitespace-nowrap shrink-0">
                          {team.total.toLocaleString()} · ({team.average} avg)
                        </span>
                      </div>
                    ))}
                  </div>
                  {isTeamTie && (
                    <p className="px-6 py-3.5 border-t border-border text-sm text-muted">
                      Dead even on average. Nobody saw that coming.
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="max-w-5xl w-full mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start flex-1">
              <div className="lg:col-span-7 space-y-3">
                {view.currentQuestion.options.map((opt, idx) => {
                  const isWinner = winningIndices.includes(idx);
                  const count = view.answerDistribution[idx] ?? 0;
                  const pct =
                    view.answeredCount > 0 ? Math.round((count / view.answeredCount) * 100) : 0;
                  return (
                    <div
                      key={idx}
                      className={`rounded-2xl border bg-surface p-5 ${
                        isWinner ? 'border-success' : 'border-border'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-9 h-9 rounded-full border flex items-center justify-center font-display font-semibold text-sm shrink-0 ${
                              isWinner
                                ? 'border-success text-success bg-surface'
                                : 'border-border text-muted bg-surface-2'
                            }`}
                          >
                            {isWinner ? (
                              <Check className="w-4 h-4 stroke-[2]" />
                            ) : (
                              OPTION_LETTERS[idx]
                            )}
                          </span>
                          <span
                            className={`font-display font-medium text-xl truncate ${
                              isWinner ? 'text-success' : 'text-text'
                            }`}
                          >
                            {opt}
                          </span>
                        </div>
                        <span className="font-mono text-base text-muted tabular-nums shrink-0">
                          {count} ({pct}%)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="lg:col-span-5 bg-surface rounded-2xl border border-border overflow-hidden">
                <div className="px-6 py-4 border-b border-border">
                  <h2 className="field-label">Leaderboard</h2>
                </div>
                <div>
                  {view.leaderboard.slice(0, 5).map((entry) => {
                    const rowTone =
                      entry.rank === 1
                        ? 'lb-row--1st'
                        : entry.rank === 2
                          ? 'lb-row--2nd'
                          : 'lb-row';
                    return (
                      <div
                        key={entry.id}
                        className={`${rowTone} px-6 py-3.5 flex items-center justify-between gap-3`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono text-xs text-faint w-6 tabular-nums shrink-0">
                            {entry.rank}.
                          </span>
                          <span className="font-medium text-lg text-text truncate">
                            {entry.name}
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-lg text-text tabular-nums shrink-0">
                          {entry.score}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </main>
      )}

      {/* FINISHED */}
      {view.status === 'finished' && (
        <main className="flex-1 flex flex-col">
          <ConfettiBurst triggerKey={`screen-finished-${view.roundNumber}`} count={110} />
          <section className="pt-10 pb-4 px-6 text-center">
            <p className="field-label">
              {view.title} · Room {view.code}
            </p>
            {view.playMode === 'team' && teamLeader && teamTrailer ? (
              isTeamTie ? (
                <>
                  <h1 className="font-display font-semibold text-4xl sm:text-6xl tracking-tight text-text mt-1">
                    Dead even. Both teams on {teamLeader.average} avg.
                  </h1>
                  <p className="text-base sm:text-lg text-muted mt-2 max-w-2xl mx-auto">
                    Nobody saw that coming.
                  </p>
                </>
              ) : (
                <>
                  <h1 className="font-display font-semibold text-4xl sm:text-6xl tracking-tight text-text mt-1">
                    🏆 {teamLeader.name} take it.
                  </h1>
                  <p className="text-base sm:text-lg text-muted mt-2 tabular-nums">
                    {teamLeader.average} avg · {teamTrailer.name} {teamTrailer.average} avg
                  </p>
                  <p className="text-base text-muted mt-1">
                    {teamTrailer.name}, there&apos;s always next round.
                  </p>
                </>
              )
            ) : (
              <>
                <h1 className="font-display font-semibold text-4xl sm:text-6xl tracking-tight text-text mt-1">
                  That&apos;s a wrap.
                </h1>
                <p className="text-base sm:text-lg text-muted mt-2 max-w-2xl mx-auto">
                  {finishedSubtitle}
                </p>
              </>
            )}
          </section>

          <div className="max-w-4xl w-full mx-auto px-6 py-10 flex-1 space-y-8">
            {view.playMode === 'team' ? (
              <div className="border-t border-border pt-6 space-y-4">
                <h2 className="field-label">Individual top 3</h2>
                <PodiumDisplay entries={view.leaderboard} large />
              </div>
            ) : (
              <PodiumDisplay entries={view.leaderboard} large />
            )}

            {view.playMode === 'team' && view.leaderboard.length > 0 && (
              <div className="border-t border-border pt-6">
                <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                  <div className="px-6 py-4 border-b border-border">
                    <h2 className="field-label">Full scoreboard</h2>
                  </div>
                  <div>
                    {view.leaderboard.map((entry) => (
                      <div
                        key={entry.id}
                        className="lb-row px-6 py-3.5 flex items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono text-xs text-faint w-7 tabular-nums shrink-0">
                            {entry.rank}.
                          </span>
                          <span className="font-medium text-lg text-text truncate">
                            {entry.name}
                          </span>
                        </div>
                        <span className="font-mono font-medium text-lg text-text tabular-nums shrink-0">
                          {entry.score} pts
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </main>
      )}
    </div>
  );
}
