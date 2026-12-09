import { useCallback, useRef, useState } from 'react';
import { Check, Clock, Lock, PauseCircle, Users } from 'lucide-react';
import type { RoomStatus, ScreenRoomView, WSServerMessage } from '../shared/types';
import { playCheer, playFanfare, playReveal } from '../lib/sound';
import { getShareUrlInfo } from '../lib/shareUrl';
import { useCheerFeed } from '../lib/useCheerFeed';
import { useCountdown, useTargetCountdown } from '../lib/useCountdown';
import { useRoomSocket } from '../lib/useRoomSocket';
import { CheerBadge } from './CheerBadge';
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
  const { activeCheers, recentCheers, pushCheer } = useCheerFeed();

  const handleWSMessage = useCallback(
    (msg: WSServerMessage) => {
      if (msg.type === 'screen:state') {
        setView(msg.payload);
        if (prevStatusRef.current !== msg.payload.status) {
          if (msg.payload.status === 'reveal') playReveal(true);
          if (msg.payload.status === 'finished') playFanfare();
          prevStatusRef.current = msg.payload.status;
        }
      } else if (msg.type === 'cheer:burst') {
        playCheer();
        pushCheer(msg.payload);
      } else if (msg.type === 'room:closed') {
        setClosedMsg(msg.message);
      }
    },
    [pushCheer],
  );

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

  const lobbyCountdown = useTargetCountdown({
    targetAt: view?.lobbyClosesAt ?? null,
    totalDurationSec: view?.lobbyTimerDurationSec ?? null,
    serverNow: view?.serverNow ?? Date.now(),
    active: view?.status === 'lobby' && Boolean(view?.lobbyClosesAt),
  });

  if (closedMsg) {
    return (
      <div className="min-h-screen cast-mode flex items-center justify-center p-6">
        <div className="bg-surface rounded-3xl border border-border max-w-md w-full p-8 text-center space-y-5">
          <MascotIllustration className="w-24 h-24 mx-auto" />
          <h1 className="font-display font-semibold text-2xl text-text">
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
          <MascotIllustration className="w-24 h-24 mx-auto" />
          <p className="font-display font-semibold text-xl text-text">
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
    return `${topWinners[0].name} takes it with ${topScore} pts.`;
  })();

  return (
    <div className={`min-h-screen cast-mode flex flex-col ${getScreenStateClass(view.status)}`}>
      {/* Quiet TV Screen Strip */}
      <header className="w-full">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-display font-bold text-lg tracking-tight text-text whitespace-nowrap shrink-0">
              noggin<span className="text-accent">.</span>
            </span>
            <span className="font-mono text-xs text-faint tabular-nums whitespace-nowrap shrink-0">
              {view.code}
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
        <main className="flex-1 max-w-5xl w-full mx-auto px-6 pt-6 pb-12 flex flex-col gap-10">
          <section className="text-center space-y-4">
            <p className="text-base text-muted break-words">
              Join on your phone at{' '}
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
                  ? 'Waiting for players…'
                  : `${view.players.length} ${view.players.length === 1 ? 'player' : 'players'} in`}
              {view.spectatorCount > 0 ? ` · ${view.spectatorCount} watching` : ''}
            </p>

            {view.status === 'lobby' && view.lobbyClosesAt && (
              <div className="max-w-md mx-auto rounded-2xl bg-surface border border-border px-5 py-3.5 space-y-2.5 text-left">
                <div className="flex items-center justify-between gap-4">
                  <span className="inline-flex items-center gap-2 text-sm font-medium text-accent">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>Doors close in</span>
                  </span>
                  <span className="font-mono font-bold text-2xl text-text tabular-nums">
                    {lobbyCountdown.formattedMMSS}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-surface-2 overflow-hidden">
                  <div
                    className="h-full bg-progress-grad rounded-full transition-all duration-300"
                    style={{ width: `${Math.round(lobbyCountdown.progress * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {view.status === 'lobby' && !view.lobbyClosesAt && view.lobbyEntryLocked && (
              <div className="inline-flex items-center gap-2 rounded-full bg-accent-soft border border-accent/30 px-4 py-1.5 text-sm font-medium text-accent">
                <Lock className="w-4 h-4 shrink-0" />
                <span>Doors closed — waiting for host</span>
              </div>
            )}
          </section>

          <div className="flex-1">
            {view.players.length === 0 ? (
              <div className="bg-surface rounded-2xl border border-border p-10 text-center space-y-3">
                <MascotIllustration className="w-24 h-24 mx-auto" />
                <p className="text-base text-muted">
                  Enter code <span className="font-mono font-semibold text-text">{view.code}</span>{' '}
                  on your phone to hop in.
                </p>
              </div>
            ) : view.playMode === 'team' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {[
                  { teamId: 'A', badgeClass: 'team-badge-a', label: teamLabelA, members: teamAPlayers },
                  { teamId: 'B', badgeClass: 'team-badge-b', label: teamLabelB, members: teamBPlayers },
                ].map((group) => (
                  <div key={group.label} className="space-y-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-xs font-bold ${group.badgeClass}`}
                      >
                        {group.teamId}
                      </span>
                      <h2 className="font-display font-semibold text-xl text-text tabular-nums">
                        {group.label} · {group.members.length}
                      </h2>
                    </div>
                    <div className="divide-y divide-border border border-border rounded-2xl bg-surface overflow-hidden">
                      {group.members.length === 0 ? (
                        <p className="px-5 py-4 text-base text-faint">Waiting for players…</p>
                      ) : (
                        group.members.map((p) => (
                          <div key={p.id} className="px-5 py-3.5 flex items-center justify-between gap-2 min-w-0">
                            <p className="font-display font-medium text-lg text-text truncate">
                              {p.name}
                            </p>
                            <CheerBadge burst={activeCheers[p.id]} />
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
                  <Users className="w-4 h-4 text-accent" />
                  Players · {view.players.length}
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {view.players.map((p) => (
                    <div
                      key={p.id}
                      className="bg-surface rounded-2xl border border-border px-5 py-4 flex items-center justify-between gap-2 min-w-0"
                    >
                      <p className="font-display font-medium text-lg text-text truncate">{p.name}</p>
                      <CheerBadge burst={activeCheers[p.id]} compact />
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
        <main className="flex-1 max-w-5xl w-full mx-auto px-6 pt-3 pb-10 flex flex-col justify-between gap-8">
          <div className="space-y-6">
            <SegmentedProgress
              total={view.totalQuestions}
              currentIndex={view.currentQuestionIndex}
            />

            <div className="flex items-center justify-between gap-6">
              <p className="field-label font-mono tabular-nums">
                Question {view.currentQuestionIndex + 1} of {view.totalQuestions}
              </p>
              <CountdownTimer
                remainingSec={countdown.remainingSec}
                label={countdown.formatted}
                size="lg"
              />
            </div>

            {view.isPaused && (
              <div className="rounded-2xl bg-surface border border-border px-5 py-3 flex items-center justify-center gap-2 font-medium text-base text-text">
                <PauseCircle className="w-5 h-5 text-muted" />
                Round paused — waiting for host
              </div>
            )}

            <h1 className="font-display font-semibold text-3xl sm:text-5xl text-text leading-tight text-balance">
              {view.currentQuestion.prompt}
            </h1>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              {view.currentQuestion.options.map((opt, idx) => (
                <div
                  key={idx}
                  className="bg-surface rounded-2xl border border-border px-6 py-5 flex items-center gap-4"
                >
                  <span
                    className={`w-10 h-10 rounded-full flex items-center justify-center font-display font-bold text-base shrink-0 opt-badge-${idx % 4}`}
                  >
                    {OPTION_LETTERS[idx]}
                  </span>
                  <span className="font-display font-medium text-2xl sm:text-3xl text-text leading-snug">
                    {opt}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {recentCheers.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-sm text-accent font-medium">
                {recentCheers.slice(0, 3).map((c) => (
                  <span
                    key={c.id}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent-soft px-3 py-1 animate-bounce"
                  >
                    <span aria-hidden="true">👏</span>
                    <span>
                      {c.spectatorName} cheered for {c.playerName}
                    </span>
                  </span>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-4 pt-4 border-t border-border">
              <span className="font-medium text-base text-muted tabular-nums">
                Answered · {view.answeredCount} of {view.players.length}
                {view.spectatorCount > 0 ? ` · ${view.spectatorCount} watching` : ''}
              </span>
              <div className="w-40 h-1.5 rounded-full bg-surface-2 overflow-hidden">
                <div
                  className="h-full bg-accent transition-all duration-200"
                  style={{
                    width: `${view.players.length > 0 ? Math.round((view.answeredCount / view.players.length) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </main>
      )}

      {/* REVEAL */}
      {view.status === 'reveal' && view.currentQuestion && (
        <main className="flex-1 max-w-5xl w-full mx-auto px-6 pt-3 pb-10 space-y-8">
          <div className="space-y-4">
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
            <div className="inline-flex items-center gap-2 rounded-[12px] bg-success-soft border border-success px-4 py-2 text-base sm:text-lg font-medium text-success">
              <Check className="w-5 h-5 stroke-[2.2] shrink-0" />
              <span>
                {winningBannerText
                  ? `${isMajority ? 'Most picked:' : 'The answer was:'} ${winningBannerText}`
                  : 'No votes were cast.'}
              </span>
            </div>
          </div>

          {view.playMode === 'team' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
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
                        <CheerBadge burst={activeCheers[entry.id]} />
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
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-7 space-y-3">
                {view.currentQuestion.options.map((opt, idx) => {
                  const isWinner = winningIndices.includes(idx);
                  const count = view.answerDistribution[idx] ?? 0;
                  const pct =
                    view.answeredCount > 0 ? Math.round((count / view.answeredCount) * 100) : 0;
                  return (
                    <div
                      key={idx}
                      className={`rounded-2xl border px-5 py-4 space-y-2.5 ${
                        isWinner ? 'border-success bg-success-soft' : 'border-border bg-surface'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-full flex items-center justify-center font-display font-bold text-sm shrink-0 ${
                              isWinner ? 'bg-success text-on-accent' : `opt-badge-${idx % 4}`
                            }`}
                          >
                            {isWinner ? (
                              <Check className="w-4 h-4 stroke-[2.5]" />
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
                      <div className="h-1.5 rounded-full bg-surface-2 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            isWinner ? 'bg-success' : 'bg-faint/45'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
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
                          <CheerBadge burst={activeCheers[entry.id]} />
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
          <section className="pt-8 pb-4 px-6 text-center">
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
              <div className="space-y-4">
                <h2 className="field-label">Individual top 3</h2>
                <PodiumDisplay entries={view.leaderboard} large />
              </div>
            ) : (
              <PodiumDisplay entries={view.leaderboard} large />
            )}

            {view.playMode === 'team' && view.leaderboard.length > 0 && (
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
                        <CheerBadge burst={activeCheers[entry.id]} />
                      </div>
                      <span className="font-mono font-medium text-lg text-text tabular-nums shrink-0">
                        {entry.score} pts
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </main>
      )}
    </div>
  );
}
