import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Clock, Lock, PauseCircle, Repeat2, Share2, X } from 'lucide-react';
import type { CheerEvent, PlayerRoomView, RoomStatus, TeamId, WSServerMessage } from '../shared/types';
import {
  ApiRequestError,
  checkRoom,
  joinRoom,
  type GameUnderwayInfo,
  type RoomCheckResult,
} from '../lib/api';
import {
  clearPlayerSession,
  clearSpectatorSession,
  getPlayerSession,
  savePlayerSession,
} from '../lib/storage';
import {
  nudgeVibrate,
  playCheer,
  playFanfare,
  playLockIn,
  playRematchChime,
  playReveal,
  playRoundStartChime,
} from '../lib/sound';
import { useCheerFeed } from '../lib/useCheerFeed';
import { useCountdown, useTargetCountdown } from '../lib/useCountdown';
import { useRoomSocket } from '../lib/useRoomSocket';
import { CheerBadge } from './CheerBadge';
import { ConfettiBurst } from './ConfettiBurst';
import { GameUnderwayView } from './GameUnderwayView';
import { LobbyCanvas } from './LobbyCanvas';
import {
  CountdownTimer,
  MascotIllustration,
  PodiumDisplay,
} from './QuizGraphics';
import { ShareResultModal } from './ShareResultModal';
import type { PlayerSharePayload } from '../lib/shareCard';

interface PlayerViewProps {
  code: string;
  onExitHome: () => void;
  onNavigateJoin: () => void;
  onNavigateWatch: (code: string) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function formatNameList(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

function getPlayerStateClasses(status: RoomStatus): string {
  return status === 'finished' ? 'bg-podium' : 'bg-ambient';
}

export function PlayerView({ code, onExitHome, onNavigateJoin, onNavigateWatch }: PlayerViewProps) {
  const normalizedCode = code.toUpperCase();
  const [session, setSession] = useState(() => getPlayerSession(normalizedCode));
  const [nameInput, setNameInput] = useState('');
  const [quickRoomInfo, setQuickRoomInfo] = useState<RoomCheckResult | null>(null);
  const [quickTeam, setQuickTeam] = useState<TeamId | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [underwayInfo, setUnderwayInfo] = useState<GameUnderwayInfo | null>(null);
  const [joining, setJoining] = useState(false);

  const [view, setView] = useState<PlayerRoomView | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [terminatedInfo, setTerminatedInfo] = useState<{
    message: string;
    roomClosed: boolean;
  } | null>(null);
  const [checkInTeam, setCheckInTeam] = useState<TeamId | null>(null);
  const [tabAlertLabels, setTabAlertLabels] = useState<[string, string] | null>(null);
  const [rechecking, setRechecking] = useState(false);
  const [showFullScoreboard, setShowFullScoreboard] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [recentCheers, setRecentCheers] = useState<CheerEvent[]>([]);
  const [localTapPop, setLocalTapPop] = useState(0);
  const lastCheerTapRef = useRef(0);
  const prevStatusRef = useRef<RoomStatus | null>(null);
  const prevRoundRef = useRef<number | null>(null);
  const prevQuestionIdxRef = useRef<number | null>(null);
  const defaultTitleRef = useRef<string>(
    typeof document !== 'undefined' ? document.title : 'noggin',
  );
  const { activeCheers, activeTeamCheers, pushCheer } = useCheerFeed();

  const playerSharePayload = useMemo<PlayerSharePayload | null>(() => {
    if (!view || view.status !== 'finished') return null;
    const totalPlayers = Math.max(view.fullLeaderboard.length, view.playersCount, 1);
    const myTeamRep =
      view.playMode === 'team' && view.me.team
        ? view.players.find((p) => p.team === view.me.team && p.isTeamRep) ?? null
        : null;
    const displayScore =
      view.playMode === 'team' && !view.me.isTeamRep && myTeamRep ? myTeamRep.score : view.me.score;
    return {
      kind: 'player',
      roundTitle: view.title,
      roundNumber: view.roundNumber,
      roomCode: view.code,
      playMode: view.playMode,
      playerId: view.me.id,
      playerName: view.me.name,
      score: displayScore,
      rank: view.me.rank ?? 1,
      totalPlayers,
      myTeam: view.me.team,
      leaderboard: view.fullLeaderboard,
      teamScores: view.teamScores,
      summary: view.mySummary ?? null,
    };
  }, [view]);

  // Flash browser tab title when an event happens while the player is in another tab
  useEffect(() => {
    if (typeof document === 'undefined' || !tabAlertLabels) return;
    if (!document.hidden) {
      document.title = defaultTitleRef.current;
      setTabAlertLabels(null);
      return;
    }

    let flip = false;
    document.title = tabAlertLabels[0];
    const interval = window.setInterval(() => {
      if (!document.hidden) {
        document.title = defaultTitleRef.current;
        setTabAlertLabels(null);
        return;
      }
      flip = !flip;
      document.title = flip ? tabAlertLabels[1] : tabAlertLabels[0];
    }, 1200);

    const handleVisible = () => {
      if (!document.hidden) {
        document.title = defaultTitleRef.current;
        setTabAlertLabels(null);
      }
    };
    document.addEventListener('visibilitychange', handleVisible);
    window.addEventListener('focus', handleVisible);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisible);
      window.removeEventListener('focus', handleVisible);
      document.title = defaultTitleRef.current;
    };
  }, [tabAlertLabels]);

  const runRoomCheck = useCallback(async () => {
    setRechecking(true);
    setJoinError(null);
    const res = await checkRoom(normalizedCode);
    setRechecking(false);
    if (res.ok) {
      setQuickRoomInfo(res.room);
      if (res.room.playMode !== 'team') {
        setQuickTeam(null);
      }
      if (!res.room.canJoin) {
        setUnderwayInfo({
          code: res.room.code,
          roomTitle: res.room.title,
          roomStatus: res.room.status,
          playMode: res.room.playMode,
          currentQuestionNumber: res.room.currentQuestionNumber,
          totalQuestions: res.room.totalQuestions,
          playersCount: res.room.playersCount,
          lobbyEntryLocked: res.room.lobbyEntryLocked,
        });
      } else {
        setUnderwayInfo(null);
      }
    } else if (res.error) {
      setUnderwayInfo(null);
      setJoinError(res.error);
    }
  }, [normalizedCode]);

  useEffect(() => {
    if (session) return;
    let cancelled = false;
    checkRoom(normalizedCode).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setQuickRoomInfo(res.room);
        if (res.room.playMode !== 'team') {
          setQuickTeam(null);
        }
        if (!res.room.canJoin) {
          setUnderwayInfo({
            code: res.room.code,
            roomTitle: res.room.title,
            roomStatus: res.room.status,
            playMode: res.room.playMode,
            currentQuestionNumber: res.room.currentQuestionNumber,
            totalQuestions: res.room.totalQuestions,
            playersCount: res.room.playersCount,
            lobbyEntryLocked: res.room.lobbyEntryLocked,
          });
        } else {
          setUnderwayInfo(null);
        }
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
      if (msg.type === 'player:state') {
        const next = msg.payload;
        setView(next);
        setErrorBanner(null);

        const prevStatus = prevStatusRef.current;
        const prevRound = prevRoundRef.current;
        const prevQIdx = prevQuestionIdxRef.current;

        // Sync team choice whenever check-in opens
        if ((next.status === 'setup' || next.status === 'lobby') && !next.me.readyForRound) {
          setCheckInTeam((curr) => curr ?? next.me.team);
        }

        // Next round check-in wake-up cue
        const isNewRematchCheckIn =
          (next.status === 'setup' || next.status === 'lobby') &&
          !next.me.readyForRound &&
          ((prevRound !== null && next.roundNumber > prevRound) || prevStatus === 'finished');

        if (isNewRematchCheckIn) {
          setShowFullScoreboard(false);
          setCheckInTeam(next.me.team);
          playRematchChime();
          nudgeVibrate([80, 50, 80]);
          if (typeof document !== 'undefined' && document.hidden) {
            setTabAlertLabels([`Round ${next.roundNumber} open · noggin`, "Tap I'm in · noggin"]);
          }
        }

        if (next.status !== 'finished') {
          setShowShareModal(false);
        }

        if (prevStatus !== next.status) {
          if (
            next.status === 'question' &&
            (prevStatus === 'lobby' || prevStatus === 'setup')
          ) {
            // Wake-up cue right when Question 1 begins (no 3-2-1 delay)
            playRoundStartChime();
            nudgeVibrate([120, 60, 120]);
            if (typeof document !== 'undefined' && document.hidden) {
              setTabAlertLabels(['Live now! · noggin', 'Question 1 · noggin']);
            }
          } else if (next.status === 'reveal') {
            playReveal(next.myAnswer?.isCorrect ?? null);
          } else if (next.status === 'finished') {
            playFanfare();
          }
          prevStatusRef.current = next.status;
        } else if (
          next.status === 'question' &&
          prevQIdx !== null &&
          next.currentQuestionIndex !== prevQIdx &&
          typeof document !== 'undefined' &&
          document.hidden
        ) {
          setTabAlertLabels([
            `Question ${next.currentQuestionIndex + 1} · noggin`,
            'Your turn · noggin',
          ]);
        }

        prevRoundRef.current = next.roundNumber;
        prevQuestionIdxRef.current = next.currentQuestionIndex;
      } else if (msg.type === 'cheer:burst') {
        pushCheer(msg.payload);
        setRecentCheers((prev) => [msg.payload, ...prev].slice(0, 3));
        if (session && msg.payload.playerId === session.playerId) {
          playCheer();
        }
      } else if (msg.type === 'error') {
        setErrorBanner(msg.message);
      } else if (msg.type === 'kicked' || msg.type === 'room:closed') {
        clearPlayerSession(normalizedCode);
        setTerminatedInfo({
          message: msg.message,
          roomClosed: msg.type === 'room:closed',
        });
      }
    },
    [normalizedCode, pushCheer, session],
  );

  const { status: wsStatus, send } = useRoomSocket({
    authMessage: session
      ? { type: 'auth:player', code: session.code, playerId: session.playerId }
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

  const quickLobbyCountdown = useTargetCountdown({
    targetAt: quickRoomInfo?.lobbyClosesAt ?? null,
    totalDurationSec: quickRoomInfo?.lobbyTimerDurationSec ?? null,
    serverNow: quickRoomInfo?.serverNow ?? Date.now(),
    active: !session && Boolean(quickRoomInfo?.canJoin && quickRoomInfo?.lobbyClosesAt),
  });

  const activeLobbyCountdown = useTargetCountdown({
    targetAt: view?.lobbyClosesAt ?? null,
    totalDurationSec: view?.lobbyTimerDurationSec ?? null,
    serverNow: view?.serverNow ?? Date.now(),
    active: view?.status === 'lobby' && Boolean(view?.lobbyClosesAt),
  });

  const isQuickTeamRoom = quickRoomInfo?.playMode === 'team';
  const quickTeamMissing = Boolean(isQuickTeamRoom && !quickTeam);

  const handleQuickJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nameInput.trim();
    if (!cleanName) {
      setJoinError('We need your name to get you in.');
      return;
    }

    if (isQuickTeamRoom && !quickTeam) {
      setJoinError('Pick a team first.');
      return;
    }

    setJoining(true);
    setJoinError(null);
    try {
      const data = await joinRoom(normalizedCode, {
        name: cleanName.slice(0, 16),
        role: 'player',
        team: isQuickTeamRoom ? (quickTeam ?? undefined) : undefined,
      });
      if (!data.playerId) {
        setJoinError('Could not join room. Try again.');
        setJoining(false);
        return;
      }
      clearSpectatorSession(normalizedCode);
      const nextSession = { code: data.code, playerId: data.playerId, name: data.name };
      savePlayerSession(nextSession);
      setSession(nextSession);
    } catch (err) {
      if (err instanceof ApiRequestError && err.gameUnderway) {
        setUnderwayInfo(err.gameUnderway);
        setJoining(false);
        return;
      }
      setJoinError(
        err instanceof Error
          ? err.message
          : "That didn't go through. Check your connection and try again.",
      );
      setJoining(false);
    }
  };

  if (terminatedInfo) {
    const canRecheckSameLink = !terminatedInfo.roomClosed;
    return (
      <div className="min-h-screen bg-ambient text-text flex items-center justify-center p-5">
        <div className="bg-surface rounded-3xl border border-border max-w-sm w-full p-7 text-center space-y-4">
          <MascotIllustration className="w-24 h-24 mx-auto" />
          <h1 className="font-display font-semibold text-xl text-text">
            {terminatedInfo.roomClosed ? "This room's closed." : 'Missed this round.'}
          </h1>
          <p className="text-sm text-muted leading-relaxed">{terminatedInfo.message}</p>
          <div className="space-y-2 pt-1">
            {canRecheckSameLink && (
              <button
                type="button"
                onClick={() => {
                  setTerminatedInfo(null);
                  setView(null);
                  setSession(null);
                  prevStatusRef.current = null;
                  prevRoundRef.current = null;
                  prevQuestionIdxRef.current = null;
                  void runRoomCheck();
                }}
                className="btn-primary w-full h-12 text-sm cursor-pointer"
              >
                Check same link
              </button>
            )}
            <button
              type="button"
              onClick={onExitHome}
              className={`${canRecheckSameLink ? 'btn-secondary' : 'btn-primary'} w-full h-12 text-sm cursor-pointer`}
            >
              Back to home
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Stylish Game Underway gate for new joiners once a round has started
  if (!session && underwayInfo) {
    return (
      <GameUnderwayView
        info={underwayInfo}
        onWatchLive={
          underwayInfo.playMode === 'team' ? () => onNavigateWatch(normalizedCode) : undefined
        }
        onRetryCheck={runRoomCheck}
        rechecking={rechecking}
        onTryAnotherCode={onNavigateJoin}
        onExitHome={onExitHome}
      />
    );
  }

  // Direct link name entry when player hasn't joined this room yet
  if (!session) {
    return (
      <div className="min-h-screen bg-ambient text-text flex flex-col">
        <div className="flex-1 max-w-md w-full mx-auto px-6 pt-12 pb-8 flex flex-col justify-between">
          <div className="space-y-6">
            <div className="space-y-1">
              <p className="field-label font-mono">Room {normalizedCode}</p>
              <h1 className="font-display font-semibold text-[28px] text-text leading-tight">
                {quickRoomInfo?.title && quickRoomInfo.title !== 'Untitled round'
                  ? quickRoomInfo.title
                  : 'Join the round'}
              </h1>
            </div>

            {quickRoomInfo?.canJoin && quickRoomInfo.lobbyClosesAt && (
              <div className="rounded-2xl border border-border bg-surface p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-accent">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>Doors close in</span>
                  </span>
                  <span className="font-mono font-bold text-sm text-text tabular-nums">
                    {quickLobbyCountdown.formattedMMSS}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-surface-2 overflow-hidden">
                  <div
                    className="h-full bg-progress-grad rounded-full transition-all duration-300"
                    style={{ width: `${Math.round(quickLobbyCountdown.progress * 100)}%` }}
                  />
                </div>
              </div>
            )}

            <form onSubmit={handleQuickJoin} className="card space-y-4 p-5 sm:p-6">
              <div>
                <label htmlFor="quick-name" className="field-label block mb-2">
                  Your name
                </label>
                <input
                  id="quick-name"
                  type="text"
                  maxLength={16}
                  autoFocus
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Sam"
                  className="w-full h-12 rounded-[14px] border border-border bg-bg px-4 text-base font-medium text-text placeholder:text-faint focus:outline-none focus:border-accent"
                />
              </div>

              {isQuickTeamRoom && quickRoomInfo && (
                <div className="space-y-2 pt-1">
                  <span className="field-label block">Which team?</span>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setQuickTeam('A');
                        setJoinError(null);
                      }}
                      className={`h-12 rounded-[14px] border px-3 text-sm font-medium truncate transition-colors cursor-pointer ${
                        quickTeam === 'A'
                          ? 'bg-accent border-accent text-on-accent'
                          : 'bg-bg border-border text-text hover:border-text-faint'
                      }`}
                    >
                      {quickRoomInfo.teamAName || 'Team 1'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQuickTeam('B');
                        setJoinError(null);
                      }}
                      className={`h-12 rounded-[14px] border px-3 text-sm font-medium truncate transition-colors cursor-pointer ${
                        quickTeam === 'B'
                          ? 'bg-accent border-accent text-on-accent'
                          : 'bg-bg border-border text-text hover:border-text-faint'
                      }`}
                    >
                      {quickRoomInfo.teamBName || 'Team 2'}
                    </button>
                  </div>
                  {quickTeamMissing && (
                    <p className="text-xs text-faint">pick a team first</p>
                  )}
                </div>
              )}

              {joinError && (
                <p className="text-sm font-medium text-danger" role="alert">
                  {joinError}
                </p>
              )}

              <button
                type="submit"
                disabled={joining || quickTeamMissing}
                className="btn-primary w-full h-[52px] text-base flex items-center justify-center gap-2 cursor-pointer"
              >
                {joining ? 'Setting things up…' : 'Let me in'}
                <ArrowRight className="w-4 h-4" />
              </button>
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
          <p className="font-display font-semibold text-lg text-text">Setting things up…</p>
        </div>
      </div>
    );
  }

  const handleSelectChoice = (choiceIdx: number) => {
    if (view.status !== 'question' || view.isPaused || view.myAnswer !== null) return;
    playLockIn();
    send({
      type: 'player:submit_answer',
      questionIndex: view.currentQuestionIndex,
      choiceIndex: choiceIdx,
    });
  };

  const leaveRoom = () => {
    send({ type: 'player:leave' });
    clearPlayerSession(normalizedCode);
    onExitHome();
  };

  const handleConfirmRound = () => {
    const selectedTeam =
      view.playMode === 'team' ? (checkInTeam ?? view.me.team ?? undefined) : undefined;
    if (view.playMode === 'team' && !selectedTeam) {
      setErrorBanner('Pick a team first.');
      return;
    }
    setErrorBanner(null);
    playLockIn();
    send({ type: 'player:confirm_round', team: selectedTeam });
  };

  const myTeamName =
    view.playMode === 'team'
      ? view.me.team === 'A'
        ? view.teamAName || 'Team 1'
        : view.me.team === 'B'
          ? view.teamBName || 'Team 2'
          : null
      : null;

  const isTeamMode = view.playMode === 'team';
  const isActiveRep = !isTeamMode || view.me.isTeamRep;
  const myTeamRep =
    isTeamMode && view.me.team
      ? view.players.find((p) => p.team === view.me.team && p.isTeamRep) ?? null
      : null;
  const myTeamVote =
    isTeamMode && view.me.team
      ? view.teamVotes.find((v) => v.team === view.me.team) ?? null
      : null;
  const otherTeamId: TeamId | null =
    isTeamMode && view.me.team ? (view.me.team === 'A' ? 'B' : 'A') : null;
  const otherTeamName =
    otherTeamId === 'A'
      ? view.teamAName || 'Team 1'
      : otherTeamId === 'B'
        ? view.teamBName || 'Team 2'
        : null;
  const myTeamMembers =
    isTeamMode && view.me.team ? view.players.filter((p) => p.team === view.me.team) : [];
  const otherTeamMembers =
    isTeamMode && otherTeamId ? view.players.filter((p) => p.team === otherTeamId) : [];

  const handleTeammateCheer = () => {
    if (!isTeamMode || isActiveRep || !myTeamRep) return;
    const now = Date.now();
    if (now - lastCheerTapRef.current < 240) return;
    lastCheerTapRef.current = now;
    setLocalTapPop((c) => c + 1);
    playCheer();
    send({ type: 'player:cheer' });
  };

  const currentWinningIndices = (() => {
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

  const isMajorityQuestion = view.currentQuestion?.scoring === 'majority';
  const winningAnswerText =
    view.currentQuestion && currentWinningIndices.length > 0
      ? currentWinningIndices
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

  const finishedSubtext = (() => {
    const lb = view.fullLeaderboard;
    if (view.playersCount <= 1 || lb.length <= 1) {
      return `Solo round. You scored ${view.me.score} — invite some friends next time.`;
    }
    const topScore = lb[0].score;
    const winners = lb.filter((e) => e.score === topScore);
    if (winners.length > 1) {
      return `It's a tie! ${formatNameList(winners.map((w) => w.name))} finished on ${topScore}.`;
    }
    if (view.me.rank === 1) {
      return 'Solid work. You take this one.';
    }
    if (view.me.rank === view.playersCount) {
      return "Somebody had to bring up the rear. Next round's yours.";
    }
    return `Solid work. ${winners[0].name} takes this one.`;
  })();

  return (
    <div className={`min-h-screen text-text flex flex-col ${getPlayerStateClasses(view.status)}`}>
      {/* OPT-IN CHECK-IN FOR NEXT ROUND (REMATCH) */}
      {(view.status === 'setup' || view.status === 'lobby') && !view.me.readyForRound && (
        <main className="flex-1 max-w-md w-full mx-auto px-6 py-8 flex flex-col justify-between gap-6 min-w-0">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="field-label font-mono">Room {view.code}</span>
            <span className="font-mono text-xs text-faint tabular-nums">
              Round {view.roundNumber}
            </span>
          </div>

          <div className="bg-surface rounded-3xl border border-border overflow-hidden">
            <div className="h-1.5 w-full bg-accent-grad" aria-hidden="true" />
            <div className="p-6 sm:p-7 space-y-6 text-center">
              <div className="space-y-2">
                <p className="field-label text-accent tabular-nums">
                  Round {view.roundNumber} opening
                </p>
                <h1 className="font-display font-semibold text-[28px] text-text leading-tight text-balance">
                  Still playing, {view.me.name}?
                </h1>
                <p className="text-sm text-muted leading-relaxed">
                  {view.status === 'setup'
                    ? 'The host is picking questions for the next round. Check in to hold your spot.'
                    : 'Tap below to join the next round. Only checked-in players will start.'}
                </p>
              </div>

              {view.status === 'lobby' && view.lobbyClosesAt && (
                <div className="rounded-2xl border border-border bg-surface-2 p-3.5 space-y-2 text-left">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-accent">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>Starting in</span>
                    </span>
                    <span className="font-mono font-bold text-sm text-text tabular-nums">
                      {activeLobbyCountdown.formattedMMSS}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-surface overflow-hidden">
                    <div
                      className="h-full bg-progress-grad rounded-full transition-all duration-300"
                      style={{ width: `${Math.round(activeLobbyCountdown.progress * 100)}%` }}
                    />
                  </div>
                </div>
              )}

              {view.playMode === 'team' && (
                <div className="space-y-2 text-left">
                  <span className="field-label block">Your team</span>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(['A', 'B'] as const).map((t) => {
                      const active = (checkInTeam ?? view.me.team) === t;
                      const label =
                        t === 'A' ? view.teamAName || 'Team 1' : view.teamBName || 'Team 2';
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setCheckInTeam(t)}
                          className={`h-11 rounded-[12px] border px-3 text-sm font-medium truncate transition-colors cursor-pointer ${
                            active
                              ? 'bg-accent border-accent text-on-accent'
                              : 'border-border bg-bg text-text hover:border-accent'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {errorBanner && (
                <p className="text-xs font-medium text-danger" role="alert">
                  {errorBanner}
                </p>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleConfirmRound}
                  disabled={view.playMode === 'team' && !(checkInTeam ?? view.me.team)}
                  className="btn-primary w-full h-[52px] text-base flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  <span>I&apos;m in</span>
                </button>
                <button
                  type="button"
                  onClick={leaveRoom}
                  className="btn-ghost w-full h-10 text-sm cursor-pointer"
                >
                  Sit this one out
                </button>
              </div>
            </div>
          </div>

          <p className="text-center text-xs text-faint tabular-nums">
            {view.playersCount} {view.playersCount === 1 ? 'player' : 'players'} checked in so far
          </p>
        </main>
      )}

      {/* SETUP / LOBBY (CHECKED IN) */}
      {(view.status === 'setup' || view.status === 'lobby') && view.me.readyForRound && (
        <main className="flex-1 max-w-lg w-full mx-auto px-6 py-6 flex flex-col justify-between gap-6 min-w-0">
          <div className="space-y-6">
            <div className="flex items-center justify-between text-xs text-muted">
              <span className="field-label font-mono">Room {view.code}</span>
              <button
                type="button"
                onClick={leaveRoom}
                className="btn-ghost text-xs underline underline-offset-4 px-2 py-1 cursor-pointer"
              >
                Leave
              </button>
            </div>

            <div className="text-center space-y-1 min-w-0">
              <p className="text-sm text-muted truncate">
                Hey {view.me.name}
                {myTeamName ? ` · ${myTeamName}` : ''}
              </p>
              <h1 className="font-display font-semibold text-[28px] text-text">
                You&apos;re in
              </h1>
              <p className="text-sm text-muted">
                {view.status === 'setup'
                  ? 'Host is picking the questions — hang tight.'
                  : view.lobbyClosesAt
                    ? 'Starting when the waiting timer hits zero.'
                    : 'Waiting for the host to start. We’ll chime when it kicks off.'}
              </p>
            </div>

            {view.status === 'lobby' && view.lobbyClosesAt && (
              <div className="rounded-2xl border border-border bg-surface p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-accent">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>Starting in</span>
                  </span>
                  <span className="font-mono font-bold text-base text-text tabular-nums">
                    {activeLobbyCountdown.formattedMMSS}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-surface-2 overflow-hidden">
                  <div
                    className="h-full bg-progress-grad rounded-full transition-all duration-300"
                    style={{ width: `${Math.round(activeLobbyCountdown.progress * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {view.playMode === 'team' && view.me.team === null && (
              <div className="card space-y-3">
                <span className="field-label block">Which team?</span>
                <p className="text-xs text-muted">
                  The host switched to Team mode — pick your side before the round starts.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => send({ type: 'player:set_team', team: 'A' })}
                    className="btn-secondary h-12 text-sm px-3 truncate cursor-pointer"
                  >
                    {view.teamAName || 'Team 1'}
                  </button>
                  <button
                    type="button"
                    onClick={() => send({ type: 'player:set_team', team: 'B' })}
                    className="btn-secondary h-12 text-sm px-3 truncate cursor-pointer"
                  >
                    {view.teamBName || 'Team 2'}
                  </button>
                </div>
              </div>
            )}

            {view.playMode === 'team' && view.me.team !== null ? (
              <div className="space-y-4 min-w-0">
                <LobbyCanvas
                  players={view.players.filter((p) => p.team === 'A' || p.team === 'B')}
                  myPlayerId={view.me.id}
                  playMode="team"
                  teamAName={view.teamAName}
                  teamBName={view.teamBName}
                  activeCheers={activeCheers}
                  heightClassName={
                    view.players.length > 12
                      ? 'h-[300px] sm:h-[330px]'
                      : 'h-[260px] sm:h-[280px]'
                  }
                  subtitle="Both sides are separated here — tap any teammate below to vote."
                />

                <div className="bg-surface rounded-2xl border border-border p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="field-label truncate">{myTeamName}</p>
                      <h2 className="font-display font-semibold text-lg text-text mt-0.5">
                        Vote for your team rep
                      </h2>
                      <p className="text-xs text-muted mt-0.5">
                        {myTeamVote?.status === 'solo'
                          ? 'You are the only one on this side right now — invite teammates or hold the fort.'
                          : myTeamVote?.status === 'tied'
                            ? 'Votes are tied — switch a vote or ask the host to break it.'
                            : myTeamVote?.status === 'selected' && myTeamRep
                              ? `${myTeamRep.name} is leading — everyone else cheers them on.`
                              : 'Tap a teammate below to pick who answers for the team.'}
                      </p>
                    </div>
                    {otherTeamId && otherTeamName && (
                      <button
                        type="button"
                        onClick={() => send({ type: 'player:set_team', team: otherTeamId })}
                        className="btn-secondary inline-flex items-center gap-1.5 px-3 h-8 text-xs cursor-pointer shrink-0"
                      >
                        <Repeat2 className="w-3.5 h-3.5" />
                        <span className="truncate max-w-[96px]">{otherTeamName}</span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {myTeamMembers.map((p) => {
                      const isVotedByMe = view.me.votedForPlayerId === p.id;
                      const isRep = p.isTeamRep;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() =>
                            send({ type: 'player:vote_rep', targetPlayerId: p.id })
                          }
                          className={`w-full px-3.5 py-3 rounded-[14px] border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer min-w-0 ${
                            isVotedByMe
                              ? 'bg-accent-soft/50 border-accent text-text'
                              : isRep
                                ? 'bg-surface-2/60 border-border text-text hover:border-accent'
                                : 'bg-bg border-border text-text hover:border-accent'
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="font-medium text-sm text-text truncate">
                              {p.name}
                              {p.id === view.me.id ? ' (You)' : ''}
                            </span>
                            {isRep && (
                              <span className="rounded-md bg-accent text-on-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0">
                                Rep
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono text-xs text-muted tabular-nums">
                              {p.voteCount} {p.voteCount === 1 ? 'vote' : 'votes'}
                            </span>
                            {isVotedByMe && (
                              <Check className="w-4 h-4 text-accent stroke-[2.5]" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {otherTeamName && (
                  <div className="bg-surface rounded-2xl border border-border px-4 py-3.5 flex items-center justify-between gap-3 text-xs">
                    <span className="font-medium text-muted truncate">
                      {otherTeamName} · {otherTeamMembers.length}{' '}
                      {otherTeamMembers.length === 1 ? 'member' : 'members'}
                    </span>
                    <span className="text-text font-medium truncate">
                      {(() => {
                        const otherRep = otherTeamMembers.find((p) => p.isTeamRep);
                        if (otherRep) return `Rep: ${otherRep.name}`;
                        if (otherTeamMembers.length === 0) return 'Waiting…';
                        return 'Voting…';
                      })()}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3 min-w-0">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-display font-semibold text-base text-text truncate">
                    {view.title || 'Trivia round'}
                  </p>
                  <p className="text-sm text-muted tabular-nums whitespace-nowrap shrink-0">
                    {view.playersCount} {view.playersCount === 1 ? 'player' : 'players'} in
                  </p>
                </div>

                <LobbyCanvas
                  players={view.players}
                  myPlayerId={view.me.id}
                  activeCheers={activeCheers}
                  heightClassName={
                    view.players.length > 15
                      ? 'h-[320px] sm:h-[360px]'
                      : view.players.length > 6
                        ? 'h-[280px] sm:h-[320px]'
                        : 'h-[240px] sm:h-[280px]'
                  }
                  subtitle="Everyone's avatars float here until the round starts."
                />
              </div>
            )}
          </div>

          <p className="text-center text-xs text-faint pb-2">
            Keep this open — the first question will pop right up.
          </p>
        </main>
      )}

      {/* QUESTION */}
      {view.status === 'question' && view.currentQuestion && (
        <main className="flex-1 max-w-lg w-full mx-auto px-6 py-5 flex flex-col justify-between gap-6 min-w-0">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 text-xs min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate font-medium text-muted">
                  {view.me.name}
                  {myTeamName ? ` · ${myTeamName}` : ''}
                  {isTeamMode ? (isActiveRep ? ' · Rep' : ' · Cheering') : ''}
                </span>
                <CheerBadge burst={activeCheers[view.me.id]} />
              </div>
              <span className="font-mono tabular-nums font-medium text-text shrink-0">
                {isActiveRep
                  ? `${view.me.score} pts`
                  : myTeamRep
                    ? `${myTeamRep.name}: ${myTeamRep.score} pts`
                    : '0 pts'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="field-label tabular-nums">
                Question {view.currentQuestionIndex + 1}
              </p>
              <CountdownTimer
                remainingSec={countdown.remainingSec}
                label={countdown.formatted}
              />
            </div>

            {wsStatus === 'reconnecting' && (
              <div className="rounded-xl bg-warning-soft px-4 py-2 text-xs font-medium text-warning text-center">
                Hold on — reconnecting… Your spot&apos;s saved.
              </div>
            )}

            {view.isPaused && (
              <div className="rounded-xl bg-surface border border-border px-4 py-2.5 flex items-center justify-center gap-2 text-sm font-medium text-text">
                <PauseCircle className="w-4 h-4 shrink-0 text-muted" />
                Round paused — waiting for host
              </div>
            )}

            {isActiveRep &&
              !view.isPaused &&
              view.myAnswer === null &&
              countdown.remainingSec > 0 &&
              countdown.remainingSec <= 5 && (
                <div className="rounded-xl bg-danger-soft px-4 py-2 text-xs font-medium text-center text-danger">
                  5 seconds — lock it in!
                </div>
              )}

            {errorBanner && (
              <div className="rounded-xl bg-danger-soft px-4 py-2 text-xs font-medium text-center text-danger">
                {errorBanner}
              </div>
            )}

            <h1 className="font-display font-semibold text-xl sm:text-2xl text-text leading-snug text-balance break-words pt-2">
              {view.currentQuestion.prompt}
            </h1>
          </div>

          {!isActiveRep ? (
            <div className="space-y-4 pb-2 min-w-0">
              <div className="space-y-2">
                {view.currentQuestion.options.map((opt, idx) => (
                  <div
                    key={idx}
                    className="rounded-[12px] border border-border bg-surface px-3.5 py-2.5 flex items-center gap-3 min-w-0"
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
                {view.myTeamRepAnswer && myTeamRep
                  ? `${myTeamRep.name} locked in · ${view.answeredCount} of ${view.playersCount} reps`
                  : myTeamRep
                    ? `Waiting for ${myTeamRep.name} · ${view.answeredCount} of ${view.playersCount} reps`
                    : `${view.answeredCount} of ${view.playersCount} answered`}
              </p>

              {myTeamRep && (
                <div className="bg-surface rounded-2xl border border-border p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="field-label truncate">
                        Backing {myTeamRep.name}
                      </span>
                      <CheerBadge burst={activeCheers[myTeamRep.id]} compact />
                    </div>
                    <CheerBadge burst={view.me.team ? activeTeamCheers[view.me.team] : undefined} compact />
                  </div>
                  <button
                    type="button"
                    onClick={handleTeammateCheer}
                    className="btn-primary w-full h-14 text-lg font-display font-bold flex items-center justify-center gap-2.5 cursor-pointer select-none"
                  >
                    <span aria-hidden="true">👏</span>
                    <span>Cheer for {myTeamRep.name}</span>
                    {localTapPop > 1 && (
                      <span className="font-mono text-sm opacity-90 tabular-nums">
                        +{localTapPop}
                      </span>
                    )}
                  </button>
                  {recentCheers.length > 0 && (
                    <p className="text-xs text-muted truncate">
                      👏 {recentCheers[0].spectatorName} cheered for {recentCheers[0].playerName}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : view.myAnswer !== null ? (
            <div className="space-y-4 my-auto min-w-0">
              <div className="answer-btn answer-btn--locked flex items-center justify-between gap-3 min-w-0">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="w-8 h-8 rounded-full bg-accent text-on-accent flex items-center justify-center font-display font-semibold text-xs shrink-0">
                    <Lock className="w-3.5 h-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 break-words">
                    {OPTION_LETTERS[view.myAnswer.choiceIndex]}.{' '}
                    {view.currentQuestion.options[view.myAnswer.choiceIndex]}
                  </span>
                </div>
                <span className="field-label text-accent shrink-0">Locked</span>
              </div>
              <p className="text-center text-xs text-muted tabular-nums">
                Locked in · {view.answeredCount} of {view.playersCount} answered
              </p>
            </div>
          ) : countdown.remainingMs <= 0 && !view.isPaused ? (
            <div className="bg-surface rounded-2xl border border-border p-6 text-center space-y-2 my-auto">
              <div className="w-11 h-11 rounded-full bg-danger-soft flex items-center justify-center mx-auto">
                <Clock className="w-5 h-5 text-danger" />
              </div>
              <h2 className="font-display font-semibold text-lg text-text">Time&apos;s up.</h2>
              <p className="text-sm text-muted">
                No answer this round. You&apos;ll get &apos;em next question.
              </p>
            </div>
          ) : (
            <div className="space-y-3 pb-4 min-w-0">
              {view.currentQuestion.options.map((opt, idx) => (
                <button
                  key={idx}
                  type="button"
                  disabled={view.isPaused || countdown.remainingMs <= 0}
                  onClick={() => handleSelectChoice(idx)}
                  className="answer-btn w-full min-h-[58px] flex items-center gap-3.5 text-left active:scale-[0.99] cursor-pointer disabled:opacity-50"
                >
                  <span
                    className={`w-8 h-8 rounded-full flex items-center justify-center font-display font-bold text-xs shrink-0 opt-badge-${idx % 4}`}
                  >
                    {OPTION_LETTERS[idx]}
                  </span>
                  <span className="leading-snug min-w-0 flex-1 break-words">{opt}</span>
                </button>
              ))}
            </div>
          )}
        </main>
      )}

      {/* REVEAL */}
      {view.status === 'reveal' && view.currentQuestion && (
        <main className="flex-1 max-w-lg w-full mx-auto px-6 py-6 space-y-5 min-w-0">
          <p className="field-label font-mono tabular-nums">
            Question {view.currentQuestionIndex + 1}
          </p>

          {!isActiveRep ? (
            <>
              {view.myTeamRepAnswer?.isCorrect === true && (
                <div className="bg-success-soft rounded-2xl border border-success p-6 text-center space-y-2">
                  <div className="w-11 h-11 rounded-full bg-success text-on-accent flex items-center justify-center mx-auto">
                    <Check className="w-5 h-5 stroke-[2.5]" />
                  </div>
                  <h2 className="font-display font-semibold text-2xl text-success">
                    {myTeamRep ? `${myTeamRep.name} nailed it!` : 'Your team nailed it!'}
                  </h2>
                  <p className="text-sm text-text tabular-nums">
                    +{view.myTeamRepAnswer.points} points for {myTeamName}.
                  </p>
                </div>
              )}

              {view.myTeamRepAnswer?.isCorrect === false && (
                <div className="bg-danger-soft rounded-2xl border border-danger p-6 text-center space-y-2">
                  <div className="w-11 h-11 rounded-full bg-danger text-on-accent flex items-center justify-center mx-auto">
                    <X className="w-5 h-5 stroke-[2.5]" />
                  </div>
                  <h2 className="font-display font-semibold text-2xl text-danger">
                    {myTeamRep ? `${myTeamRep.name} missed it.` : 'Not this time.'}
                  </h2>
                  <p className="text-sm text-text break-words">
                    {winningAnswerText
                      ? `${isMajorityQuestion ? 'Room picked' : 'The answer was'} ${winningAnswerText}.`
                      : 'Keep backing them for the next one.'}
                  </p>
                </div>
              )}

              {view.myTeamRepAnswer === null && (
                <div className="bg-surface rounded-2xl border border-border p-6 text-center space-y-2">
                  <div className="w-11 h-11 rounded-full bg-surface-2 flex items-center justify-center mx-auto">
                    <Clock className="w-5 h-5 text-muted" />
                  </div>
                  <h2 className="font-display font-semibold text-2xl text-text">
                    No answer locked in.
                  </h2>
                  <p className="text-sm text-muted break-words">
                    {winningAnswerText
                      ? `${isMajorityQuestion ? 'Room picked' : 'The answer was'} ${winningAnswerText}.`
                      : "Next one's yours."}
                  </p>
                </div>
              )}
            </>
          ) : (
            <>
              {view.myAnswer?.isCorrect === true && view.myAnswer.isFastest && (
                <div className="bg-success-soft rounded-2xl border border-success p-6 text-center space-y-2">
                  <div className="w-11 h-11 rounded-full bg-success text-on-accent flex items-center justify-center mx-auto">
                    <Check className="w-5 h-5 stroke-[2.5]" />
                  </div>
                  <h2 className="font-display font-semibold text-2xl text-success">
                    {isMajorityQuestion ? 'With the room — and fastest.' : 'Nailed it — and fastest.'}
                  </h2>
                  <p className="text-sm text-text tabular-nums">
                    +{view.myAnswer.points} points · Speed bonus: +{view.myAnswer.speedBonus}.
                  </p>
                </div>
              )}

              {view.myAnswer?.isCorrect === true && !view.myAnswer.isFastest && (
                <div className="bg-success-soft rounded-2xl border border-success p-6 text-center space-y-2">
                  <div className="w-11 h-11 rounded-full bg-success text-on-accent flex items-center justify-center mx-auto">
                    <Check className="w-5 h-5 stroke-[2.5]" />
                  </div>
                  <h2 className="font-display font-semibold text-2xl text-success">
                    {isMajorityQuestion ? 'Matched the room.' : 'Nailed it.'}
                  </h2>
                  <p className="text-sm text-text tabular-nums">
                    +{view.myAnswer.points} points · You&apos;re at {view.me.score}.
                  </p>
                </div>
              )}

              {view.myAnswer?.isCorrect === false && (
                <div className="bg-danger-soft rounded-2xl border border-danger p-6 text-center space-y-2">
                  <div className="w-11 h-11 rounded-full bg-danger text-on-accent flex items-center justify-center mx-auto">
                    <X className="w-5 h-5 stroke-[2.5]" />
                  </div>
                  <h2 className="font-display font-semibold text-2xl text-danger">
                    Not this time.
                  </h2>
                  <p className="text-sm text-text break-words">
                    {winningAnswerText
                      ? `${isMajorityQuestion ? 'Room picked' : 'The answer was'} ${winningAnswerText}.`
                      : `You're at ${view.me.score} pts.`}
                  </p>
                </div>
              )}

              {view.myAnswer === null && (
                <div className="bg-surface rounded-2xl border border-border p-6 text-center space-y-2">
                  <div className="w-11 h-11 rounded-full bg-surface-2 flex items-center justify-center mx-auto">
                    <Clock className="w-5 h-5 text-muted" />
                  </div>
                  <h2 className="font-display font-semibold text-2xl text-text">
                    No answer this round.
                  </h2>
                  <p className="text-sm text-muted break-words">
                    {winningAnswerText
                      ? `${isMajorityQuestion ? 'Room picked' : 'The answer was'} ${winningAnswerText}.`
                      : "Next one's yours."}
                  </p>
                </div>
              )}
            </>
          )}

          {view.playMode === 'team' ? (
            <>
              <div className="bg-surface rounded-2xl border border-border p-5 flex items-center justify-between gap-3">
                <div>
                  <p className="field-label">
                    {isActiveRep ? 'Your score' : myTeamRep ? `${myTeamRep.name}'s score` : 'Team score'}
                  </p>
                  <p className="font-mono font-semibold text-xl text-text tabular-nums mt-0.5">
                    {(isActiveRep ? view.me.score : myTeamRep?.score ?? 0)} pts
                  </p>
                </div>
                <div className="text-right">
                  <p className="field-label">Rankings</p>
                  <p className="text-sm font-medium text-muted mt-1">
                    Revealed at the end
                  </p>
                </div>
              </div>

              {view.teamScores.length > 0 && (
                <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-border">
                    <h2 className="field-label">Team score</h2>
                  </div>
                  <div className="divide-y divide-border">
                    {view.teamScores.map((team) => (
                      <div
                        key={team.team}
                        className="px-5 py-3.5 flex items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-medium text-base text-text truncate">
                            {team.name}
                          </span>
                          <CheerBadge burst={activeTeamCheers[team.team]} compact />
                        </div>
                        <span className="text-sm text-muted tabular-nums whitespace-nowrap shrink-0">
                          {team.total.toLocaleString()} · ({team.average} avg)
                        </span>
                      </div>
                    ))}
                  </div>
                  {isTeamTie && (
                    <p className="px-5 py-3 border-t border-border text-xs text-muted">
                      Dead even on average. Nobody saw that coming.
                    </p>
                  )}
                </div>
              )}

              {!isActiveRep && myTeamRep && (
                <button
                  type="button"
                  onClick={handleTeammateCheer}
                  className="btn-primary w-full h-13 text-base font-display font-bold flex items-center justify-center gap-2 cursor-pointer select-none"
                >
                  <span aria-hidden="true">👏</span>
                  <span>Cheer for {myTeamRep.name}</span>
                </button>
              )}
            </>
          ) : (
            <>
              <div className="bg-surface rounded-2xl border border-border overflow-hidden divide-y divide-border">
                {view.currentQuestion.options.map((opt, idx) => {
                  const isWinner = currentWinningIndices.includes(idx);
                  const isMyChoice = view.myAnswer?.choiceIndex === idx;
                  return (
                    <div
                      key={idx}
                      className={`px-4 py-3 text-sm flex items-center justify-between gap-3 min-w-0 ${
                        isWinner
                          ? 'bg-success-soft text-success font-medium'
                          : isMyChoice
                            ? 'bg-danger-soft text-danger'
                            : 'text-text'
                      }`}
                    >
                      <span className="min-w-0 flex-1 break-words">
                        {OPTION_LETTERS[idx]}. {opt}
                      </span>
                      {isWinner && <Check className="w-4 h-4 shrink-0" />}
                      {!isWinner && isMyChoice && <X className="w-4 h-4 shrink-0" />}
                    </div>
                  );
                })}
              </div>

              <div className="bg-surface rounded-2xl border border-border p-5 flex items-center justify-between gap-3">
                <div>
                  <p className="field-label">Your score</p>
                  <p className="font-mono font-semibold text-xl text-text tabular-nums mt-0.5">
                    {view.me.score} pts
                  </p>
                </div>
                <div className="text-right">
                  <p className="field-label">Rankings</p>
                  <p className="text-sm font-medium text-muted mt-1">
                    Revealed at the end
                  </p>
                </div>
              </div>
            </>
          )}
        </main>
      )}

      {/* FINISHED */}
      {view.status === 'finished' && (
        <>
          <ConfettiBurst triggerKey={`player-finished-${view.roundNumber}`} count={80} />
          <header className="pt-8 pb-3 px-6 text-center">
            {view.playMode === 'team' && teamLeader && teamTrailer ? (
              isTeamTie ? (
                <div className="space-y-2">
                  <p className="field-label">That&apos;s a wrap</p>
                  <h1 className="font-display font-semibold text-3xl text-text">
                    Dead even. Both teams on {teamLeader.average} avg.
                  </h1>
                  <p className="text-sm text-muted">Nobody saw that coming.</p>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="field-label">That&apos;s a wrap</p>
                  <h1 className="font-display font-semibold text-3xl text-text">
                    🏆 {teamLeader.name} take it.
                  </h1>
                  <p className="text-sm text-muted tabular-nums">
                    {teamLeader.average} avg · {teamTrailer.name} {teamTrailer.average} avg
                  </p>
                  <p className="text-sm text-muted">
                    {teamTrailer.name}, there&apos;s always next round.
                  </p>
                </div>
              )
            ) : (
              <>
                <p className="field-label">That&apos;s a wrap</p>
                <h1 className="font-display font-semibold text-3xl text-text mt-1">
                  You finished {ordinal(view.me.rank ?? 1)}
                </h1>
                <p className="text-sm text-muted mt-1 max-w-sm mx-auto">
                  {finishedSubtext}
                </p>
                <p className="font-mono font-medium text-base text-accent mt-1.5 tabular-nums">
                  {view.me.score} pts
                </p>
                {view.mySummary && view.mySummary.questionsPlayed > 0 && (
                  <p className="text-xs text-muted mt-1 tabular-nums">
                    {view.mySummary.correctCount}/{view.mySummary.questionsPlayed} right
                    {view.mySummary.bestStreak >= 2
                      ? ` · ${view.mySummary.bestStreak} best streak`
                      : ''}
                    {view.mySummary.fastestCount >= 1
                      ? ` · ${view.mySummary.fastestCount}× fastest`
                      : ''}
                  </p>
                )}
              </>
            )}
          </header>

          <main className="flex-1 max-w-lg w-full mx-auto px-6 py-6 flex flex-col justify-between gap-6 min-w-0">
            <div className="space-y-5 min-w-0">
              {view.playMode === 'team' ? (
                <div className="space-y-3">
                  <h2 className="field-label">Individual top 3</h2>
                  <PodiumDisplay entries={view.topLeaderboard} />
                </div>
              ) : (
                <PodiumDisplay entries={view.topLeaderboard} />
              )}

              {view.fullLeaderboard.length > 0 && (
                <div className="space-y-3 pt-2">
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => setShowFullScoreboard((prev) => !prev)}
                      className="btn-ghost text-sm underline underline-offset-4 px-3 py-1.5 cursor-pointer"
                    >
                      {showFullScoreboard ? 'Hide full scoreboard' : 'Full scoreboard'}
                    </button>
                  </div>

                  {showFullScoreboard && (
                    <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                      {view.fullLeaderboard.map((entry) => {
                        const rowTone =
                          entry.rank === 1
                            ? 'lb-row--1st'
                            : entry.rank === 2
                              ? 'lb-row--2nd'
                              : 'lb-row';
                        const meOutline = entry.id === view.me.id ? 'lb-row--me' : '';
                        return (
                          <div
                            key={entry.id}
                            className={`${rowTone} ${meOutline} px-4 sm:px-5 py-3 flex items-center justify-between gap-3`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="font-mono text-xs text-faint w-6 tabular-nums shrink-0">
                                {entry.rank}.
                              </span>
                              <span className="font-medium text-sm text-text truncate">
                                {entry.name}
                                {entry.id === view.me.id ? ' (You)' : ''}
                              </span>
                              <CheerBadge burst={activeCheers[entry.id]} />
                            </div>
                            <span className="font-mono font-medium text-sm text-text tabular-nums shrink-0">
                              {entry.score} pts
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <p className="text-center text-sm text-muted">
                Stay right here if the host starts another round.
              </p>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setShowShareModal(true)}
                className="btn-primary w-full h-[52px] text-base inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>
                  {view.playMode === 'team' && teamLeader && !isTeamTie && view.me.team === teamLeader.team
                    ? 'Share team win'
                    : view.playMode === 'team' && !isActiveRep
                      ? 'Share team result'
                      : (view.me.rank ?? 0) === 1
                        ? 'Share my win'
                        : 'Share my result'}
                </span>
              </button>
              <button
                type="button"
                onClick={leaveRoom}
                className="btn-secondary w-full h-12 text-sm cursor-pointer"
              >
                Leave room
              </button>
            </div>
          </main>

          {showShareModal && playerSharePayload && (
            <ShareResultModal
              payload={playerSharePayload}
              onClose={() => setShowShareModal(false)}
            />
          )}
        </>
      )}
    </div>
  );
}
