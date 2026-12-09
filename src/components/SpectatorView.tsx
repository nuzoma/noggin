import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Clock, Eye, PauseCircle, Repeat2 } from 'lucide-react';
import { checkRoom, joinRoom, type RoomCheckResult } from '../lib/api';
import { playCheer, playFanfare, playReveal } from '../lib/sound';
import {
  clearPlayerSession,
  clearSpectatorSession,
  getSpectatorSession,
  saveSpectatorSession,
} from '../lib/storage';
import { useCheerFeed } from '../lib/useCheerFeed';
import { useCountdown, useTargetCountdown } from '../lib/useCountdown';
import { useRoomSocket } from '../lib/useRoomSocket';
import type { SpectatorRoomView, TeamId, WSServerMessage } from '../shared/types';
import { CheerBadge } from './CheerBadge';
import { ConfettiBurst } from './ConfettiBurst';
import { LobbyCanvas } from './LobbyCanvas';
import {
  CountdownTimer,
  MascotIllustration,
  PodiumDisplay,
  SegmentedProgress,
} from './QuizGraphics';

interface SpectatorViewProps {
  code: string;
  onExitHome: () => void;
  onSwitchToPlay: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export function SpectatorView({
  code,
  onExitHome,
  onSwitchToPlay,
}: SpectatorViewProps) {
  const normalizedCode = code.toUpperCase();
  const [session, setSession] = useState(() => getSpectatorSession(normalizedCode));
  const [nameInput, setNameInput] = useState('');
  const [roomInfo, setRoomInfo] = useState<RoomCheckResult | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<TeamId | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const [view, setView] = useState<SpectatorRoomView | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [terminatedMsg, setTerminatedMsg] = useState<string | null>(null);
  const [pickingPlayer, setPickingPlayer] = useState(false);
  const [localTapPop, setLocalTapPop] = useState(0);
  const lastCheerSendRef = useRef(0);
  const prevStatusRef = useRef<string | null>(null);

  const { activeCheers, activeTeamCheers, recentCheers, pushCheer } = useCheerFeed();

  useEffect(() => {
    if (session) return;
    let cancelled = false;
    checkRoom(normalizedCode).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setRoomInfo(res.room);
      } else if (res.error) {
        setJoinError(res.error);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [normalizedCode, session]);

  const handleWSMessage = useCallback(
    (msg: WSServerMessage) => {
      if (msg.type === 'spectator:state') {
        setView(msg.payload);
        setErrorBanner(null);
        if (prevStatusRef.current !== msg.payload.status) {
          if (msg.payload.status === 'reveal') playReveal(null);
          if (msg.payload.status === 'finished') playFanfare();
          prevStatusRef.current = msg.payload.status;
        }
      } else if (msg.type === 'cheer:burst') {
        pushCheer(msg.payload);
      } else if (msg.type === 'error') {
        setErrorBanner(msg.message);
      } else if (msg.type === 'kicked' || msg.type === 'room:closed') {
        clearSpectatorSession(normalizedCode);
        setTerminatedMsg(msg.message);
      }
    },
    [normalizedCode, pushCheer],
  );

  const { status: wsStatus, send } = useRoomSocket({
    authMessage: session
      ? { type: 'auth:spectator', code: session.code, spectatorId: session.spectatorId }
      : null,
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

  useEffect(() => {
    if (localTapPop === 0) return;
    const t = window.setTimeout(() => setLocalTapPop(0), 1100);
    return () => window.clearTimeout(t);
  }, [localTapPop]);

  const handleJoinAsSpectator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (roomInfo && roomInfo.playMode !== 'team') {
      setJoinError('Cheering is only available in Team Mode.');
      return;
    }
    const cleanName = nameInput.trim();
    if (!cleanName) {
      setJoinError('Enter your name so your team sees who’s cheering.');
      return;
    }
    if (!selectedTeam) {
      setJoinError('Pick which team you are cheering for.');
      return;
    }

    setJoining(true);
    setJoinError(null);
    try {
      const data = await joinRoom(normalizedCode, {
        name: cleanName.slice(0, 16),
        role: 'spectator',
        team: selectedTeam,
      });
      if (!data.spectatorId) {
        setJoinError('Could not join to cheer. Try again.');
        setJoining(false);
        return;
      }
      clearPlayerSession(normalizedCode);
      const nextSession = {
        code: data.code,
        spectatorId: data.spectatorId,
        name: data.name,
      };
      saveSpectatorSession(nextSession);
      setSession(nextSession);
    } catch (err) {
      setJoinError(
        err instanceof Error
          ? err.message
          : "That didn't go through. Check your connection and try again.",
      );
      setJoining(false);
    }
  };

  if (terminatedMsg) {
    return (
      <div className="min-h-screen bg-ambient text-text flex items-center justify-center p-5">
        <div className="bg-surface rounded-3xl border border-border max-w-sm w-full p-7 text-center space-y-4">
          <MascotIllustration className="w-24 h-24 mx-auto" />
          <h1 className="font-display font-semibold text-xl text-text">
            This room&apos;s closed.
          </h1>
          <p className="text-sm text-muted leading-relaxed">{terminatedMsg}</p>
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

  if (!session) {
    if (roomInfo && roomInfo.playMode !== 'team') {
      return (
        <div className="min-h-screen bg-ambient text-text flex items-center justify-center p-5">
          <div className="bg-surface rounded-3xl border border-border max-w-sm w-full p-7 text-center space-y-4">
            <MascotIllustration className="w-24 h-24 mx-auto" />
            <h1 className="font-display font-semibold text-xl text-text">
              Cheering is only for Team Mode.
            </h1>
            <p className="text-sm text-muted leading-relaxed">
              This round is individual play, so everyone plays for themselves.
            </p>
            <div className="space-y-2 pt-1">
              {roomInfo.canJoin && (
                <button
                  type="button"
                  onClick={onSwitchToPlay}
                  className="btn-primary w-full h-12 text-sm cursor-pointer"
                >
                  Join as player
                </button>
              )}
              <button
                type="button"
                onClick={onExitHome}
                className={`${roomInfo.canJoin ? 'btn-secondary' : 'btn-primary'} w-full h-12 text-sm cursor-pointer`}
              >
                Back to home
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-ambient text-text flex flex-col">
        <div className="flex-1 max-w-md w-full mx-auto px-6 pt-12 pb-8 flex flex-col justify-between">
          <div className="space-y-6">
            <div className="space-y-1">
              <p className="field-label font-mono inline-flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-accent" />
                <span>Cheering Room {normalizedCode}</span>
              </p>
              <h1 className="font-display font-semibold text-[28px] text-text leading-tight">
                {roomInfo?.title && roomInfo.title !== 'Untitled round'
                  ? roomInfo.title
                  : 'Cheer for your team'}
              </h1>
              <p className="text-sm text-muted">
                Pick your team and hype up the teammate playing for you.
              </p>
            </div>

            <form onSubmit={handleJoinAsSpectator} className="card space-y-4 p-5 sm:p-6">
              <div>
                <label htmlFor="spectator-name" className="field-label block mb-2">
                  Your name
                </label>
                <input
                  id="spectator-name"
                  type="text"
                  maxLength={16}
                  autoFocus
                  value={nameInput}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    setJoinError(null);
                  }}
                  placeholder="Ada"
                  className="w-full h-12 rounded-[14px] border border-border bg-bg px-4 text-base font-medium text-text placeholder:text-faint focus:outline-none focus:border-accent"
                />
              </div>

              {roomInfo && (
                <div className="space-y-2 pt-1">
                  <span className="field-label block">Which team?</span>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTeam('A');
                        setJoinError(null);
                      }}
                      className={`h-12 rounded-[14px] border px-3 text-sm font-medium truncate transition-colors cursor-pointer ${
                        selectedTeam === 'A'
                          ? 'bg-accent border-accent text-on-accent'
                          : 'bg-bg border-border text-text hover:border-text-faint'
                      }`}
                    >
                      {roomInfo.teamAName || 'Team 1'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTeam('B');
                        setJoinError(null);
                      }}
                      className={`h-12 rounded-[14px] border px-3 text-sm font-medium truncate transition-colors cursor-pointer ${
                        selectedTeam === 'B'
                          ? 'bg-accent border-accent text-on-accent'
                          : 'bg-bg border-border text-text hover:border-text-faint'
                      }`}
                    >
                      {roomInfo.teamBName || 'Team 2'}
                    </button>
                  </div>
                  {!selectedTeam && <p className="text-xs text-faint">pick a team first</p>}
                </div>
              )}

              {joinError && (
                <p className="text-sm font-medium text-danger" role="alert">
                  {joinError}
                </p>
              )}

              <button
                type="submit"
                disabled={joining || (Boolean(roomInfo) && !selectedTeam)}
                className="btn-primary w-full h-[52px] text-base flex items-center justify-center gap-2 cursor-pointer"
              >
                {joining ? 'Joining sidelines…' : 'Join & cheer'}
                <ArrowRight className="w-4 h-4" />
              </button>

              {roomInfo?.canJoin && (
                <button
                  type="button"
                  onClick={onSwitchToPlay}
                  className="btn-ghost w-full h-10 text-xs underline underline-offset-4 cursor-pointer"
                >
                  Want to play for a team instead?
                </button>
              )}
            </form>
          </div>

          <button
            type="button"
            onClick={onExitHome}
            className="btn-ghost text-sm py-4 cursor-pointer"
          >
            Back to home
          </button>
        </div>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="min-h-screen bg-ambient text-text flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <MascotIllustration className="w-24 h-24 mx-auto" />
          <p className="font-display font-semibold text-lg text-text">
            Tuning into Room {normalizedCode}…
          </p>
        </div>
      </div>
    );
  }

  const myTeamName =
    view.me.team === 'A'
      ? view.teamAName || 'Team 1'
      : view.me.team === 'B'
        ? view.teamBName || 'Team 2'
        : null;

  const teamPlayers = view.me.team
    ? view.players.filter((p) => p.team === view.me.team)
    : view.players;

  const explicitBacked = view.me.backingPlayerId
    ? teamPlayers.find((p) => p.id === view.me.backingPlayerId) ?? null
    : null;
  const backedPlayer =
    explicitBacked ?? (teamPlayers.length === 1 ? teamPlayers[0] : null);
  const canSwitchTeammate = teamPlayers.length > 1;
  const showPicker =
    Boolean(view.me.team && !backedPlayer && teamPlayers.length > 0) ||
    (pickingPlayer && canSwitchTeammate);

  const handleSelectTeam = (team: TeamId) => {
    send({ type: 'spectator:set_team', team });
    setPickingPlayer(false);
    setErrorBanner(null);
  };

  const handleSelectBacking = (playerId: string) => {
    send({ type: 'spectator:set_backing', playerId });
    setPickingPlayer(false);
    setErrorBanner(null);
  };

  const handleCheer = () => {
    if (!backedPlayer) return;
    const now = Date.now();
    if (now - lastCheerSendRef.current < 240) return;
    lastCheerSendRef.current = now;
    playCheer();
    setLocalTapPop((c) => c + 1);
    send({ type: 'spectator:cheer' });
  };

  const handleLeave = () => {
    send({ type: 'spectator:leave' });
    clearSpectatorSession(normalizedCode);
    onExitHome();
  };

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

  const teamLeader = view.teamScores[0];
  const teamTrailer = view.teamScores[1];
  const isTeamTie =
    view.playMode === 'team' &&
    teamLeader !== undefined &&
    teamTrailer !== undefined &&
    teamLeader.average === teamTrailer.average;

  return (
    <div
      className={`min-h-screen text-text flex flex-col ${
        view.status === 'finished' ? 'bg-podium' : 'bg-ambient'
      }`}
    >
      <header className="w-full">
        <div className="max-w-lg w-full mx-auto px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-display font-bold text-lg tracking-tight text-text shrink-0">
              noggin<span className="text-accent">.</span>
            </span>
            <span className="font-mono text-xs text-faint tabular-nums shrink-0">
              {view.code}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-muted truncate">
              <Eye className="w-3.5 h-3.5 text-accent shrink-0" />
              <span className="truncate">
                {myTeamName ? `${myTeamName}` : 'Cheering'}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={handleLeave}
            className="btn-ghost text-xs underline underline-offset-4 px-2 py-1 cursor-pointer shrink-0"
          >
            Leave
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-lg w-full mx-auto px-6 pb-10 pt-2 space-y-5 min-w-0">
        {wsStatus === 'reconnecting' && (
          <div className="rounded-xl bg-warning-soft px-4 py-2 text-xs font-medium text-warning text-center">
            Hold on — reconnecting…
          </div>
        )}

        {errorBanner && (
          <div className="rounded-xl bg-danger-soft px-4 py-2 text-xs font-medium text-danger text-center">
            {errorBanner}
          </div>
        )}

        {/* Team Cheer Action Card */}
        <section className="card p-4 sm:p-5 space-y-4">
          {!view.me.team ? (
            <div className="space-y-3">
              <div>
                <h2 className="font-display font-semibold text-base text-text">
                  Which team are you cheering for?
                </h2>
                <p className="text-xs text-muted">
                  Pick your side so your cheers hype up your team&apos;s player.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleSelectTeam('A')}
                  className="btn-secondary h-12 text-sm px-3 truncate cursor-pointer"
                >
                  {view.teamAName || 'Team 1'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectTeam('B')}
                  className="btn-secondary h-12 text-sm px-3 truncate cursor-pointer"
                >
                  {view.teamBName || 'Team 2'}
                </button>
              </div>
            </div>
          ) : backedPlayer && !showPicker ? (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between gap-3 min-w-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="field-label truncate">
                      Cheering for {myTeamName}
                    </p>
                    <CheerBadge burst={activeTeamCheers[view.me.team]} compact />
                  </div>
                  <div className="flex items-center gap-2 min-w-0 mt-0.5">
                    <p className="font-display font-semibold text-lg text-text truncate">
                      {backedPlayer.name}
                    </p>
                    <CheerBadge burst={activeCheers[backedPlayer.id]} compact />
                  </div>
                </div>
                {canSwitchTeammate && (
                  <button
                    type="button"
                    onClick={() => setPickingPlayer(true)}
                    className="btn-secondary inline-flex items-center gap-1.5 px-3 h-9 text-xs cursor-pointer shrink-0"
                  >
                    <Repeat2 className="w-3.5 h-3.5" />
                    Switch
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleCheer}
                className="btn-primary w-full h-14 text-lg font-display font-bold flex items-center justify-center gap-2.5 cursor-pointer select-none"
              >
                <span aria-hidden="true">👏</span>
                <span>Cheer for {backedPlayer.name}</span>
                {localTapPop > 1 && (
                  <span className="font-mono text-sm opacity-90 tabular-nums">
                    +{localTapPop}
                  </span>
                )}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display font-semibold text-base text-text">
                    {teamPlayers.length === 0
                      ? `Cheering for ${myTeamName}`
                      : `Pick a teammate on ${myTeamName}`}
                  </h2>
                  <p className="text-xs text-muted">
                    Your cheers pop up next to your team&apos;s player on the host screen.
                  </p>
                </div>
                {backedPlayer && (
                  <button
                    type="button"
                    onClick={() => setPickingPlayer(false)}
                    className="btn-ghost text-xs px-2 py-1 cursor-pointer shrink-0"
                  >
                    Done
                  </button>
                )}
              </div>

              {teamPlayers.length === 0 ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted py-3 text-center bg-surface-2 rounded-xl px-3">
                    Waiting for a player on {myTeamName} to hop in…
                  </p>
                  {(view.status === 'setup' || view.status === 'lobby') && (
                    <div className="flex items-center justify-center gap-2 text-xs text-muted">
                      <span>Wrong side?</span>
                      <button
                        type="button"
                        onClick={() => handleSelectTeam(view.me.team === 'A' ? 'B' : 'A')}
                        className="text-accent font-medium hover:underline underline-offset-4 cursor-pointer"
                      >
                        Switch to{' '}
                        {view.me.team === 'A'
                          ? view.teamBName || 'Team 2'
                          : view.teamAName || 'Team 1'}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {teamPlayers.map((p) => {
                    const isBacked = p.id === view.me.backingPlayerId;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectBacking(p.id)}
                        className={`px-3.5 py-2.5 rounded-[12px] border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer min-w-0 ${
                          isBacked
                            ? 'bg-accent-soft border-accent text-text font-semibold'
                            : 'bg-bg border-border text-text hover:border-accent'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-medium truncate">{p.name}</p>
                            {p.isTeamRep && (
                              <span className="rounded bg-accent text-on-accent px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0">
                                Rep
                              </span>
                            )}
                          </div>
                          {myTeamName && (
                            <p className="text-[11px] text-muted truncate">{myTeamName}</p>
                          )}
                        </div>
                        {isBacked && <Check className="w-4 h-4 text-accent shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {recentCheers.length > 0 && (
            <div className="pt-2 border-t border-border flex flex-wrap items-center gap-2 text-xs text-muted">
              <span>👏</span>
              <span className="truncate">
                {recentCheers[0].spectatorName} cheered for {recentCheers[0].playerName}
              </span>
            </div>
          )}
        </section>

        {/* LIVE GAME VIEW FOR SPECTATORS */}
        {(view.status === 'setup' || view.status === 'lobby') && (
          <section className="bg-surface rounded-2xl border border-border p-5 space-y-4">
            <div className="space-y-1">
              <p className="field-label">Up next</p>
              <h1 className="font-display font-semibold text-2xl text-text">
                {view.title || 'Trivia round'}
              </h1>
              <p className="text-sm text-muted tabular-nums">
                {view.status === 'setup'
                  ? 'Host is picking the questions…'
                  : `${view.players.length} ${view.players.length === 1 ? 'player' : 'players'} in${
                      view.spectatorCount > 0 ? ` · ${view.spectatorCount} watching` : ''
                    }`}
              </p>
            </div>

            {view.status === 'lobby' && view.lobbyClosesAt && (
              <div className="rounded-xl border border-border bg-surface-2 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-accent">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>Starting in</span>
                  </span>
                  <span className="font-mono font-bold text-sm text-text tabular-nums">
                    {lobbyCountdown.formattedMMSS}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-surface overflow-hidden">
                  <div
                    className="h-full bg-progress-grad rounded-full transition-all duration-300"
                    style={{ width: `${Math.round(lobbyCountdown.progress * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {view.status === 'lobby' && view.playMode === 'team' && (
              <LobbyCanvas
                players={view.players.filter((p) => p.team === 'A' || p.team === 'B')}
                playMode="team"
                teamAName={view.teamAName}
                teamBName={view.teamBName}
                activeCheers={activeCheers}
                heightClassName={
                  view.players.length > 12
                    ? 'h-[300px] sm:h-[330px]'
                    : 'h-[260px] sm:h-[280px]'
                }
              />
            )}
          </section>
        )}

        {view.status === 'question' && view.currentQuestion && (
          <section className="bg-surface rounded-2xl border border-border p-5 space-y-4">
            <SegmentedProgress
              total={view.totalQuestions}
              currentIndex={view.currentQuestionIndex}
            />

            <div className="flex items-center justify-between gap-3">
              <p className="field-label font-mono tabular-nums">
                Question {view.currentQuestionIndex + 1} of {view.totalQuestions}
              </p>
              <CountdownTimer
                remainingSec={countdown.remainingSec}
                label={countdown.formatted}
              />
            </div>

            {view.isPaused && (
              <div className="rounded-xl bg-surface-2 border border-border px-4 py-2.5 flex items-center justify-center gap-2 text-sm font-medium text-text">
                <PauseCircle className="w-4 h-4 text-muted shrink-0" />
                Round paused — waiting for host
              </div>
            )}

            <h1 className="font-display font-semibold text-xl sm:text-2xl text-text leading-snug break-words">
              {view.currentQuestion.prompt}
            </h1>

            <div className="space-y-2">
              {view.currentQuestion.options.map((opt, idx) => (
                <div
                  key={idx}
                  className="rounded-[12px] border border-border bg-bg px-3.5 py-2.5 flex items-center gap-3 min-w-0"
                >
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center font-display font-bold text-xs shrink-0 opt-badge-${idx % 4}`}
                  >
                    {OPTION_LETTERS[idx]}
                  </span>
                  <span className="text-sm text-text leading-snug break-words">{opt}</span>
                </div>
              ))}
            </div>

            <p className="text-xs text-muted tabular-nums">
              {view.answeredCount} of{' '}
              {view.playMode === 'team'
                ? Math.max(1, view.players.filter((p) => p.isTeamRep).length || view.players.length)
                : view.players.length}{' '}
              answered
            </p>
          </section>
        )}

        {view.status === 'reveal' && view.currentQuestion && (
          <section className="space-y-4">
            <div className="bg-surface rounded-2xl border border-border p-5 space-y-3">
              <p className="field-label font-mono tabular-nums">
                Question {view.currentQuestionIndex + 1} of {view.totalQuestions}
              </p>
              <h1 className="font-display font-semibold text-xl text-text leading-snug break-words">
                {view.currentQuestion.prompt}
              </h1>
              <div className="inline-flex max-w-full items-center gap-2 rounded-[12px] bg-success-soft border border-success px-3.5 py-2 text-sm font-medium text-success">
                <Check className="w-4 h-4 shrink-0" />
                <span className="break-words">
                  {winningBannerText
                    ? `${isMajority ? 'Most picked:' : 'The answer was:'} ${winningBannerText}`
                    : 'No votes were cast.'}
                </span>
              </div>
            </div>

            {view.playMode === 'team' && view.teamScores.length > 0 && (
              <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                <div className="px-4 py-3 border-b border-border">
                  <h2 className="field-label">Team score</h2>
                </div>
                <div className="divide-y divide-border">
                  {view.teamScores.map((team) => (
                    <div
                      key={team.team}
                      className="px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-medium text-sm text-text truncate">{team.name}</span>
                        <CheerBadge burst={activeTeamCheers[team.team]} compact />
                      </div>
                      <span className="text-sm text-muted tabular-nums whitespace-nowrap shrink-0">
                        {team.total.toLocaleString()} · ({team.average} avg)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {view.leaderboard.length > 0 && (
              <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                <div className="px-4 py-3 border-b border-border">
                  <h2 className="field-label">Standings</h2>
                </div>
                <div>
                  {view.leaderboard.slice(0, 6).map((entry) => (
                    <div
                      key={entry.id}
                      className={`lb-row px-4 py-3 flex items-center justify-between gap-3 ${
                        entry.id === view.me.backingPlayerId ? 'bg-accent-soft/35' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-xs text-faint w-6 tabular-nums shrink-0">
                          {entry.rank}.
                        </span>
                        <span className="font-medium text-sm text-text truncate">{entry.name}</span>
                        <CheerBadge burst={activeCheers[entry.id]} />
                      </div>
                      <span className="font-mono font-semibold text-sm text-text tabular-nums shrink-0">
                        {entry.score}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {view.status === 'finished' && (
          <section className="space-y-5">
            <ConfettiBurst triggerKey={`spectator-finished-${view.roundNumber}`} count={80} />

            <div className="text-center space-y-1.5 pt-2">
              <p className="field-label">That&apos;s a wrap</p>
              {view.playMode === 'team' && teamLeader && teamTrailer ? (
                isTeamTie ? (
                  <h1 className="font-display font-semibold text-2xl sm:text-3xl text-text">
                    Dead even. Both teams on {teamLeader.average} avg.
                  </h1>
                ) : (
                  <>
                    <h1 className="font-display font-semibold text-2xl sm:text-3xl text-text">
                      🏆 {teamLeader.name} take it.
                    </h1>
                    <p className="text-sm text-muted tabular-nums">
                      {teamLeader.average} avg · {teamTrailer.name} {teamTrailer.average} avg
                    </p>
                  </>
                )
              ) : (
                <h1 className="font-display font-semibold text-2xl sm:text-3xl text-text">
                  {view.leaderboard[0]
                    ? `${view.leaderboard[0].name} wins!`
                    : 'Round finished'}
                </h1>
              )}
            </div>

            <PodiumDisplay entries={view.leaderboard} />

            {view.leaderboard.length > 0 && (
              <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                <div className="px-4 py-3 border-b border-border">
                  <h2 className="field-label">Full scoreboard</h2>
                </div>
                <div>
                  {view.leaderboard.map((entry) => (
                    <div
                      key={entry.id}
                      className={`lb-row px-4 py-3 flex items-center justify-between gap-3 ${
                        entry.id === view.me.backingPlayerId ? 'bg-accent-soft/35' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-xs text-faint w-6 tabular-nums shrink-0">
                          {entry.rank}.
                        </span>
                        <span className="font-medium text-sm text-text truncate">{entry.name}</span>
                        <CheerBadge burst={activeCheers[entry.id]} />
                      </div>
                      <span className="font-mono font-medium text-sm text-text tabular-nums shrink-0">
                        {entry.score} pts
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
