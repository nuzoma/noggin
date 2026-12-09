import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Clock,
  Crown,
  Link2,
  Lock,
  Play,
  RotateCcw,
  Share2,
  SkipForward,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { HostRoomView, QuestionInput, RoomStatus, WSServerMessage } from '../shared/types';
import { createRoom, fetchHostRoom } from '../lib/api';
import { clearHostSession, saveHostSession } from '../lib/storage';
import {
  clearCustomOrigin,
  getShareUrlInfo,
  saveCustomOrigin,
} from '../lib/shareUrl';
import { isSoundMuted, playCheer, playFanfare, playReveal, playTap, setSoundMuted } from '../lib/sound';
import { useCheerFeed } from '../lib/useCheerFeed';
import { useCountdown, useTargetCountdown } from '../lib/useCountdown';
import { useRoomSocket } from '../lib/useRoomSocket';
import { CheerBadge } from './CheerBadge';
import { ConfettiBurst } from './ConfettiBurst';
import { LobbyCanvas } from './LobbyCanvas';
import { QuestionEditor } from './QuestionEditor';
import {
  CountdownTimer,
  MascotIllustration,
  PodiumDisplay,
  SegmentedProgress,
} from './QuizGraphics';
import { ShareResultModal } from './ShareResultModal';
import type { HostSharePayload } from '../lib/shareCard';

interface HostViewProps {
  hostToken: string;
  onExitHome: () => void;
  onNewGame: (newHostToken: string) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

const LOBBY_TIMER_PRESETS: { label: string; sec: number | null }[] = [
  { label: 'Off', sec: null },
  { label: '1m', sec: 60 },
  { label: '2m', sec: 120 },
  { label: '3m', sec: 180 },
  { label: '5m', sec: 300 },
  { label: '10m', sec: 600 },
];

function formatNameList(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

function getHostStateClasses(status: RoomStatus): string {
  return status === 'finished' ? 'bg-podium' : 'bg-ambient';
}

export function HostView({ hostToken, onExitHome, onNewGame }: HostViewProps) {
  const [room, setRoom] = useState<HostRoomView | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [closedMsg, setClosedMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [shareInfo, setShareInfo] = useState(() => getShareUrlInfo());
  const [editingShareUrl, setEditingShareUrl] = useState(false);
  const [shareUrlInput, setShareUrlInput] = useState('');
  const [shareUrlError, setShareUrlError] = useState<string | null>(null);
  const [muted, setMuted] = useState(() => isSoundMuted());
  const [showShareModal, setShowShareModal] = useState(false);
  const prevStatusRef = useRef<string | null>(null);
  const { activeCheers, activeTeamCheers, recentCheers, pushCheer } = useCheerFeed();

  const handleWSMessage = useCallback(
    (msg: WSServerMessage) => {
      if (msg.type === 'host:state') {
        setRoom(msg.payload);
        setErrorMsg(null);
        saveHostSession({ code: msg.payload.code, hostToken: msg.payload.hostToken });

        if (msg.payload.status !== 'finished') {
          setShowShareModal(false);
        }

        if (prevStatusRef.current !== msg.payload.status) {
          if (msg.payload.status === 'reveal') playReveal(true);
          if (msg.payload.status === 'finished') playFanfare();
          prevStatusRef.current = msg.payload.status;
        }
      } else if (msg.type === 'cheer:burst') {
        playCheer();
        pushCheer(msg.payload);
      } else if (msg.type === 'error') {
        setErrorMsg(msg.message);
      } else if (msg.type === 'room:closed') {
        clearHostSession();
        setClosedMsg(msg.message);
      }
    },
    [pushCheer],
  );

  const { status: wsStatus, send } = useRoomSocket({
    authMessage: { type: 'auth:host', hostToken },
    onMessage: handleWSMessage,
  });

  const currentQuestion = room?.questions[room.currentQuestionIndex] ?? null;

  const countdown = useCountdown({
    questionStartedAt: room?.questionStartedAt ?? null,
    timeLimitSec: currentQuestion?.timeLimitSec ?? 20,
    serverNow: room?.serverNow ?? Date.now(),
    isPaused: room?.isPaused ?? false,
    pausedRemainingMs: room?.pausedRemainingMs ?? null,
    active: room?.status === 'question',
  });

  const lobbyCountdown = useTargetCountdown({
    targetAt: room?.lobbyClosesAt ?? null,
    totalDurationSec: room?.lobbyTimerDurationSec ?? null,
    serverNow: room?.serverNow ?? Date.now(),
    active: room?.status === 'lobby' && Boolean(room?.lobbyClosesAt),
  });

  useEffect(() => {
    let cancelled = false;
    fetchHostRoom(hostToken).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setRoom((prev) => prev ?? result.room);
      } else if (result.notFound) {
        clearHostSession();
        setClosedMsg(result.error || 'Host room not found or expired.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [hostToken]);

  useEffect(() => {
    setConfirmCancel(false);
  }, [room?.status]);

  const hostSharePayload = useMemo<HostSharePayload | null>(() => {
    if (!room || room.status !== 'finished') return null;
    const questionsPlayed = Math.min(
      room.questions.length,
      Math.max(1, room.currentQuestionIndex + 1),
    );
    return {
      kind: 'host',
      roundTitle: room.title,
      roundNumber: room.roundNumber,
      roomCode: room.code,
      playMode: room.playMode,
      questionsPlayed,
      leaderboard: room.leaderboard,
      teamScores: room.teamScores,
    };
  }, [room]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setSoundMuted(next);
  };

  const joinUrl =
    room && shareInfo.effectiveOrigin
      ? `${shareInfo.effectiveOrigin}/?code=${encodeURIComponent(room.code)}`
      : '';

  const copyCode = () => {
    if (!room) return;
    navigator.clipboard.writeText(room.code).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const copyJoinLink = () => {
    if (!joinUrl) return;
    navigator.clipboard.writeText(joinUrl).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleSaveCustomShareUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = shareUrlInput.trim();
    if (!trimmed) {
      clearCustomOrigin();
      setShareInfo(getShareUrlInfo());
      setShareUrlError(null);
      setEditingShareUrl(false);
      return;
    }
    const saved = saveCustomOrigin(trimmed);
    if (!saved) {
      setShareUrlError('Enter a valid URL (for example https://your-app.onrender.com).');
      return;
    }
    setShareInfo(getShareUrlInfo());
    setShareUrlError(null);
    setEditingShareUrl(false);
  };

  const handleCreateAnother = async () => {
    setErrorMsg(null);
    try {
      const data = await createRoom();
      saveHostSession({ code: data.code, hostToken: data.hostToken });
      onNewGame(data.hostToken);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "That didn't go through. Check your connection and try again.",
      );
    }
  };

  if (closedMsg) {
    return (
      <div className="min-h-screen bg-ambient text-text flex items-center justify-center p-6">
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

  if (!room) {
    return (
      <div className="min-h-screen bg-ambient text-text flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <MascotIllustration className="w-24 h-24 mx-auto" />
          <p className="font-display font-semibold text-lg text-text">Setting things up…</p>
        </div>
      </div>
    );
  }

  const totalQuestions = room.questions.length;
  const isLastQuestion = room.currentQuestionIndex >= totalQuestions - 1;
  const totalAnswersCurrent = room.answeredPlayerIds.length;
  const isPreGame = room.status === 'setup' || room.status === 'lobby';
  const activePlayers = isPreGame
    ? room.players.filter((p) => p.readyForRound)
    : room.players;
  const pendingPlayers = isPreGame
    ? room.players.filter((p) => !p.readyForRound)
    : [];
  const totalPlayers = activePlayers.length;
  const teamVoteA = room.teamVotes.find((v) => v.team === 'A') ?? null;
  const teamVoteB = room.teamVotes.find((v) => v.team === 'B') ?? null;
  const teamRepA = teamVoteA?.repPlayerId ?? null;
  const teamRepB = teamVoteB?.repPlayerId ?? null;
  const answeringPlayersCount =
    room.playMode === 'team'
      ? Math.max(1, room.teamVotes.filter((v) => v.repPlayerId !== null).length || totalPlayers)
      : totalPlayers;
  const answeredPct =
    answeringPlayersCount > 0 ? Math.round((totalAnswersCurrent / answeringPlayersCount) * 100) : 0;

  const teamAPlayers = activePlayers.filter((p) => p.team === 'A');
  const teamBPlayers = activePlayers.filter((p) => p.team === 'B');
  const unassignedPlayers = activePlayers.filter((p) => p.team === null);
  const teamLabelA = room.teamAName || 'Team 1';
  const teamLabelB = room.teamBName || 'Team 2';
  const hasSoloTeam =
    room.playMode === 'team' &&
    totalPlayers > 0 &&
    (teamAPlayers.length === 0 || teamBPlayers.length === 0);
  const hasUnevenTeams =
    room.playMode === 'team' &&
    teamAPlayers.length > 0 &&
    teamBPlayers.length > 0 &&
    teamAPlayers.length !== teamBPlayers.length;
  const teamVotingPending =
    room.playMode === 'team' &&
    teamAPlayers.length > 0 &&
    teamBPlayers.length > 0 &&
    (!teamRepA || !teamRepB);
  const teamVoteTied =
    room.playMode === 'team' &&
    ((teamVoteA?.status === 'tied' && !teamRepA) || (teamVoteB?.status === 'tied' && !teamRepB));

  const cannotStartLobby =
    totalQuestions < 10 ||
    totalPlayers === 0 ||
    (room.playMode === 'team' &&
      (teamAPlayers.length === 0 || teamBPlayers.length === 0 || teamVotingPending));

  const lobbyStartLabel =
    room.playMode === 'team' && (teamAPlayers.length === 0 || teamBPlayers.length === 0)
      ? totalPlayers === 0
        ? pendingPlayers.length > 0
          ? 'Waiting for check-ins'
          : 'Needs 1+ player'
        : 'Start round (needs both teams)'
      : teamVoteTied
        ? 'Break tie to start'
        : teamVotingPending
          ? 'Waiting for team votes'
          : totalPlayers === 0
            ? pendingPlayers.length > 0
              ? 'Waiting for check-ins'
              : 'Needs 1+ player'
            : 'Start round';

  const lobbyCountMessage =
    totalPlayers === 0
      ? pendingPlayers.length > 0
        ? 'Waiting for players to tap I’m in'
        : 'Waiting for players'
      : totalPlayers <= 2
        ? 'More coming?'
        : 'Ready when you are.';

  const winningIndices = currentQuestion
    ? room.currentWinningIndices.length > 0
      ? room.currentWinningIndices
      : currentQuestion.scoring === 'majority'
        ? []
        : [currentQuestion.correctIndex]
    : [];

  const isMajority = currentQuestion?.scoring === 'majority';
  const winningBannerText =
    currentQuestion && winningIndices.length > 0
      ? winningIndices
          .map((idx) => `${OPTION_LETTERS[idx]}. ${currentQuestion.options[idx]}`)
          .join(' / ')
      : '';

  const teamLeader = room.teamScores[0];
  const teamTrailer = room.teamScores[1];
  const isTeamTie =
    room.playMode === 'team' &&
    teamLeader !== undefined &&
    teamTrailer !== undefined &&
    teamLeader.average === teamTrailer.average;

  const topScore = room.leaderboard[0]?.score ?? 0;
  const topWinners =
    room.leaderboard.length > 0
      ? room.leaderboard.filter((entry) => entry.score === topScore)
      : [];

  const finishedSubtitle = (() => {
    if (room.leaderboard.length === 0) return 'No players finished this round.';
    if (room.leaderboard.length === 1) {
      return `Solo round. You scored ${room.leaderboard[0].score} — invite some players next time.`;
    }
    if (topWinners.length > 1) {
      const names = formatNameList(topWinners.map((w) => w.name));
      return `It's a tie! ${names} ${topWinners.length === 2 ? 'both' : 'all'} finished on ${topScore}.`;
    }
    return `${topWinners[0].name} takes it with ${topScore} pts.`;
  })();

  return (
    <div className={`min-h-screen text-text flex flex-col ${getHostStateClasses(room.status)}`}>
      {/* Quiet Transparent Top Strip */}
      <header className="w-full">
        <div className="max-w-4xl mx-auto px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onExitHome}
              className="font-display font-bold text-lg tracking-tight text-text hover:text-accent transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              noggin<span className="text-accent">.</span>
            </button>
            <span className="font-mono text-xs text-faint tabular-nums whitespace-nowrap shrink-0">
              {room.code}
            </span>
            {room.title && room.status !== 'setup' && (
              <span className="hidden md:inline text-sm text-muted truncate min-w-0">
                · {room.title}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute game sounds' : 'Mute game sounds'}
              className="btn-ghost w-9 h-9 flex items-center justify-center cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onExitHome}
              className="btn-ghost px-2.5 h-9 text-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              Home
            </button>
          </div>
        </div>
      </header>

      {(wsStatus === 'reconnecting' || wsStatus === 'closed') && (
        <div className="max-w-4xl w-full mx-auto px-6 pb-2">
          <div className="rounded-xl bg-warning-soft px-4 py-2 text-center text-xs font-medium text-warning">
            Hold on — reconnecting… Your spot&apos;s saved.
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="max-w-4xl w-full mx-auto px-6 pb-2">
          <div className="rounded-xl bg-danger-soft px-4 py-2 text-center text-xs font-medium text-danger break-words">
            {errorMsg}
          </div>
        </div>
      )}

      {/* STATE 1: SETUP */}
      {room.status === 'setup' && (
        <main className="flex-1">
          <QuestionEditor
            roomCode={room.code}
            title={room.title}
            playMode={room.playMode}
            teamAName={room.teamAName}
            teamBName={room.teamBName}
            lobbyTimerDurationSec={room.lobbyTimerDurationSec}
            questions={room.questions}
            onTitleChange={(nextTitle: string) =>
              send({ type: 'host:set_title', title: nextTitle })
            }
            onPlayModeChange={(playMode, teamAName, teamBName) =>
              send({ type: 'host:set_play_mode', playMode, teamAName, teamBName })
            }
            onLobbyTimerChange={(durationSec) =>
              send({ type: 'host:set_lobby_timer', durationSec })
            }
            onChange={(next: QuestionInput[]) =>
              send({ type: 'host:set_questions', questions: next })
            }
            onOpenLobby={() => {
              playTap();
              send({ type: 'host:open_lobby' });
            }}
          />
        </main>
      )}

      {/* STATE 2: LOBBY */}
      {room.status === 'lobby' && (
        <main className="flex-1 max-w-4xl w-full mx-auto px-6 pt-4 pb-10 flex flex-col gap-8 min-w-0">
          {/* Clean Hero Room Code */}
          <section className="text-center space-y-4 min-w-0">
            <p className="field-label tabular-nums">
              {room.title} · {totalQuestions} questions
              {room.spectatorCount > 0
                ? ` · ${room.spectatorCount} watching`
                : ''}
            </p>

            <div className="flex flex-col items-center gap-3">
              <button
                type="button"
                onClick={copyCode}
                title="Tap to copy room code"
                className="room-code text-[40px] sm:text-[48px] px-10 py-5 leading-none tabular-nums select-all cursor-pointer hover:border-accent transition-colors"
              >
                {room.code}
              </button>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={copyJoinLink}
                  className="btn-secondary inline-flex items-center justify-center gap-1.5 px-4 h-9 text-xs cursor-pointer whitespace-nowrap"
                >
                  {copiedLink ? (
                    <Check className="w-3.5 h-3.5 text-success" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5 text-accent" />
                  )}
                  {copiedLink ? 'Copied join link' : 'Copy join link'}
                </button>
                {copiedCode && (
                  <span className="text-xs font-medium text-success">Code copied</span>
                )}
              </div>

              <div className="text-xs text-muted flex flex-wrap items-center justify-center gap-x-2 gap-y-1 max-w-xl">
                <span>
                  Join at <span className="font-mono text-text break-all">{shareInfo.effectiveHost}</span>
                </span>
                {shareInfo.isDevPreview && (
                  <a
                    href={shareInfo.effectiveOrigin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent hover:underline underline-offset-2"
                  >
                    Open public link
                  </a>
                )}
                {(shareInfo.isDevPreview || shareInfo.isLocalhost || shareInfo.customOrigin) && (
                  <button
                    type="button"
                    onClick={() => {
                      setShareUrlInput(shareInfo.customOrigin ?? shareInfo.effectiveOrigin);
                      setShareUrlError(null);
                      setEditingShareUrl((prev) => !prev);
                    }}
                    className="text-faint hover:text-text underline underline-offset-2 cursor-pointer"
                  >
                    {editingShareUrl ? 'cancel' : 'change URL'}
                  </button>
                )}
                {shareInfo.customOrigin && !editingShareUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      clearCustomOrigin();
                      setShareInfo(getShareUrlInfo());
                    }}
                    className="text-faint hover:text-text underline underline-offset-2 cursor-pointer"
                  >
                    reset
                  </button>
                )}
              </div>

              {editingShareUrl && (
                <form
                  onSubmit={handleSaveCustomShareUrl}
                  className="w-full max-w-md flex items-center gap-2 pt-1"
                >
                  <input
                    type="text"
                    value={shareUrlInput}
                    onChange={(e) => {
                      setShareUrlInput(e.target.value);
                      setShareUrlError(null);
                    }}
                    placeholder="https://your-app.onrender.com"
                    aria-label="Custom public join URL"
                    className="flex-1 min-w-0 h-9 rounded-[10px] border border-border bg-surface px-3 text-xs font-mono text-text placeholder:text-faint focus:outline-none focus:border-accent"
                  />
                  <button
                    type="submit"
                    className="btn-secondary px-3.5 h-9 text-xs cursor-pointer whitespace-nowrap"
                  >
                    Save
                  </button>
                </form>
              )}
              {shareUrlError && (
                <p className="text-xs font-medium text-danger" role="alert">
                  {shareUrlError}
                </p>
              )}
            </div>
          </section>

          {/* Responsive Waiting Timer Control Card */}
          <section className="max-w-2xl w-full mx-auto rounded-2xl border border-border bg-surface p-4 sm:p-5 space-y-3.5 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  {room.lobbyEntryLocked ? (
                    <Lock className="w-3.5 h-3.5 text-accent shrink-0" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 text-accent shrink-0" />
                  )}
                  <span className="field-label">Waiting timer</span>
                </div>
                <p className="text-xs text-muted">
                  {room.lobbyClosesAt
                    ? 'Auto-starts when time hits zero · Open for joins until start'
                    : 'Optional countdown — anyone with the link can join until you start.'}
                </p>
              </div>

              {room.lobbyClosesAt ? (
                <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                  <span className="font-mono font-bold text-xl text-text tabular-nums pr-1">
                    {lobbyCountdown.formattedMMSS}
                  </span>
                  <button
                    type="button"
                    onClick={() => send({ type: 'host:extend_lobby_timer', addSec: 60 })}
                    className="btn-secondary px-2.5 h-8 text-xs font-mono tabular-nums cursor-pointer whitespace-nowrap"
                  >
                    +1m
                  </button>
                  <button
                    type="button"
                    onClick={() => send({ type: 'host:set_lobby_timer', durationSec: null })}
                    className="btn-ghost px-2.5 h-8 text-xs cursor-pointer whitespace-nowrap"
                  >
                    Stop
                  </button>
                </div>
              ) : null}
            </div>

            {room.lobbyClosesAt && (
              <div className="w-full h-1.5 rounded-full bg-surface-2 overflow-hidden">
                <div
                  className="h-full bg-progress-grad rounded-full transition-all duration-300"
                  style={{ width: `${Math.round(lobbyCountdown.progress * 100)}%` }}
                />
              </div>
            )}

            <div className="w-full grid grid-cols-3 sm:grid-cols-6 gap-1.5 p-1 rounded-[12px] bg-surface-2 min-w-0">
              {LOBBY_TIMER_PRESETS.map((opt) => {
                const isActive =
                  opt.sec === null
                    ? room.lobbyTimerDurationSec === null && !room.lobbyClosesAt && !room.lobbyEntryLocked
                    : room.lobbyTimerDurationSec === opt.sec && Boolean(room.lobbyClosesAt);
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => send({ type: 'host:set_lobby_timer', durationSec: opt.sec })}
                    className={`px-2 py-1.5 rounded-[9px] text-xs font-mono font-medium text-center tabular-nums transition-colors cursor-pointer whitespace-nowrap min-w-0 ${
                      isActive ? 'bg-accent text-on-accent' : 'text-muted hover:text-text'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Players Area */}
          {room.playMode === 'team' ? (
            <div className="space-y-5 flex-1">
              {hasSoloTeam && (
                <div className="rounded-2xl border border-warning bg-warning-soft px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-sm text-text">
                    Only one team has players. Add someone to the other side, or switch to
                    Individual.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      send({
                        type: 'host:set_play_mode',
                        playMode: 'individual',
                        teamAName: null,
                        teamBName: null,
                      })
                    }
                    className="btn-secondary px-4 h-9 text-xs whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Switch to Individual
                  </button>
                </div>
              )}

              {hasUnevenTeams && (
                <p className="text-sm text-muted">
                  Teams aren&apos;t even — scores are averaged per player, so it stays fair.
                </p>
              )}

              <LobbyCanvas
                players={activePlayers.filter((p) => p.team === 'A' || p.team === 'B')}
                playMode="team"
                teamAName={teamLabelA}
                teamBName={teamLabelB}
                canKick
                onKickPlayer={(playerId) => send({ type: 'host:kick_player', playerId })}
                onSwapPlayerTeam={(playerId) => send({ type: 'host:swap_player_team', playerId })}
                onSetTeamRep={(team, playerId) => send({ type: 'host:set_team_rep', team, playerId })}
                activeCheers={activeCheers}
                heightClassName={
                  activePlayers.length > 14
                    ? 'h-[330px] sm:h-[380px]'
                    : activePlayers.length > 6
                      ? 'h-[290px] sm:h-[330px]'
                      : 'h-[250px] sm:h-[280px]'
                }
                subtitle={`Share ${room.code} — tap any player to swap, set rep, or remove.`}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {[
                  {
                    teamId: 'A' as const,
                    badgeClass: 'team-badge-a',
                    label: teamLabelA,
                    otherLabel: teamLabelB,
                    members: teamAPlayers,
                    voteSummary: teamVoteA,
                    cheerers: room.spectators.filter((s) => s.team === 'A'),
                  },
                  {
                    teamId: 'B' as const,
                    badgeClass: 'team-badge-b',
                    label: teamLabelB,
                    otherLabel: teamLabelA,
                    members: teamBPlayers,
                    voteSummary: teamVoteB,
                    cheerers: room.spectators.filter((s) => s.team === 'B'),
                  },
                ].map((group) => {
                  const chosenRep = group.members.find(
                    (m) => m.id === group.voteSummary?.repPlayerId,
                  );
                  const voteStatusLabel =
                    group.members.length === 0
                      ? null
                      : group.voteSummary?.status === 'solo'
                        ? 'Solo rep'
                        : chosenRep
                          ? `Rep: ${chosenRep.name}`
                          : group.voteSummary?.status === 'tied'
                            ? 'Tied — vote or pick rep'
                            : 'Voting for rep…';
                  return (
                    <div key={group.teamId} className="space-y-2.5 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[11px] font-bold shrink-0 ${group.badgeClass}`}
                          >
                            {group.teamId}
                          </span>
                          <h2 className="font-display font-semibold text-base text-text tabular-nums truncate">
                            {group.label} · {group.members.length}
                          </h2>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {voteStatusLabel && (
                            <span
                              className={`text-xs font-medium ${
                                group.voteSummary?.status === 'tied'
                                  ? 'text-danger'
                                  : chosenRep
                                    ? 'text-accent'
                                    : 'text-muted'
                              }`}
                            >
                              {voteStatusLabel}
                            </span>
                          )}
                          <CheerBadge burst={activeTeamCheers[group.teamId]} compact />
                        </div>
                      </div>
                      <div className="divide-y divide-border border border-border bg-surface rounded-2xl overflow-hidden">
                        {group.members.length === 0 ? (
                          <p className="px-4 py-4 text-sm text-faint">Waiting for players…</p>
                        ) : (
                          group.members.map((p) => (
                            <div
                              key={p.id}
                              className="px-4 py-3 flex items-center justify-between gap-3 min-w-0"
                            >
                              <div className="min-w-0 flex items-center gap-2">
                                <span className="font-medium text-sm text-text truncate">
                                  {p.name}
                                </span>
                                {p.isTeamRep && (
                                  <span className="rounded-md bg-accent text-on-accent px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0">
                                    Rep
                                  </span>
                                )}
                                {(group.members.length > 1 || p.voteCount > 0) && (
                                  <span className="font-mono text-xs text-muted tabular-nums shrink-0">
                                    {p.voteCount}v
                                  </span>
                                )}
                                <CheerBadge burst={activeCheers[p.id]} />
                                {!p.connected && (
                                  <span className="text-xs text-warning shrink-0">
                                    · Reconnecting
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {group.members.length > 1 && !p.isTeamRep && (
                                  <button
                                    type="button"
                                    title={`Pick ${p.name} as rep`}
                                    aria-label={`Pick ${p.name} as rep`}
                                    onClick={() =>
                                      send({
                                        type: 'host:set_team_rep',
                                        team: group.teamId,
                                        playerId: p.id,
                                      })
                                    }
                                    className="px-2 h-7 rounded-lg border border-border text-[11px] font-medium text-muted hover:text-accent hover:border-accent inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <Crown className="w-3 h-3" />
                                    <span>Set rep</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title={`Move to ${group.otherLabel}`}
                                  aria-label={`Move to ${group.otherLabel}`}
                                  onClick={() =>
                                    send({ type: 'host:swap_player_team', playerId: p.id })
                                  }
                                  className="w-8 h-8 rounded-lg flex items-center justify-center text-muted hover:text-accent cursor-pointer"
                                >
                                  <ArrowLeftRight className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Remove from lobby"
                                  aria-label="Remove from lobby"
                                  onClick={() =>
                                    send({ type: 'host:kick_player', playerId: p.id })
                                  }
                                  className="w-8 h-8 rounded-lg flex items-center justify-center text-faint hover:text-danger cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                        {group.cheerers.length > 0 && (
                          <div className="px-4 py-2.5 bg-surface-2/60 flex items-center gap-2 text-xs text-muted min-w-0">
                            <span aria-hidden="true">👏</span>
                            <span className="truncate">
                              Cheering ({group.cheerers.length}):{' '}
                              {group.cheerers.map((s) => s.name).join(', ')}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {unassignedPlayers.length > 0 && (
                <div className="space-y-2">
                  <h3 className="field-label">Waiting to pick a team</h3>
                  <div className="divide-y divide-border border border-border rounded-2xl bg-surface overflow-hidden">
                    {unassignedPlayers.map((p) => (
                      <div
                        key={p.id}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <span className="font-medium text-sm text-text">{p.name}</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              send({ type: 'host:swap_player_team', playerId: p.id })
                            }
                            className="btn-secondary px-3 h-8 text-xs cursor-pointer"
                          >
                            Move to {teamLabelA}
                          </button>
                          <button
                            type="button"
                            title="Remove from lobby"
                            aria-label="Remove from lobby"
                            onClick={() =>
                              send({ type: 'host:kick_player', playerId: p.id })
                            }
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-faint hover:text-danger cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 flex-1 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display font-semibold text-base text-text flex items-center gap-2 tabular-nums">
                  <Users className="w-4 h-4 text-accent shrink-0" />
                  <span>Players · {totalPlayers}</span>
                </h2>
                <span className="text-sm text-muted">{lobbyCountMessage}</span>
              </div>

              <LobbyCanvas
                players={activePlayers}
                canKick
                onKickPlayer={(playerId) => send({ type: 'host:kick_player', playerId })}
                activeCheers={activeCheers}
                heightClassName={
                  activePlayers.length > 15
                    ? 'h-[320px] sm:h-[380px]'
                    : activePlayers.length > 6
                      ? 'h-[280px] sm:h-[320px]'
                      : 'h-[220px] sm:h-[260px]'
                }
                subtitle={`Share ${room.code} — tap any player to manage.`}
              />
            </div>
          )}

          {pendingPlayers.length > 0 && (
            <p className="text-xs text-muted leading-relaxed tabular-nums">
              <span className="font-medium text-text">
                Not checked in yet ({pendingPlayers.length}):
              </span>{' '}
              {pendingPlayers.map((p) => p.name).join(', ')} · Only checked-in players start this
              round.
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 pt-5 border-t border-border">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => send({ type: 'host:edit_questions' })}
                className="btn-secondary px-4 h-11 text-sm cursor-pointer whitespace-nowrap"
              >
                Edit questions
              </button>
              {confirmCancel ? (
                <button
                  type="button"
                  onClick={() => send({ type: 'host:cancel_room' })}
                  className="px-4 h-11 rounded-[14px] border border-danger text-danger text-sm font-medium cursor-pointer whitespace-nowrap"
                >
                  Confirm close room
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmCancel(true)}
                  className="btn-ghost px-3.5 h-11 text-sm cursor-pointer whitespace-nowrap"
                >
                  Close room
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={cannotStartLobby}
              onClick={() => {
                playTap();
                send({ type: 'host:start_game' });
              }}
              className="btn-primary inline-flex items-center justify-center gap-2 px-7 h-[52px] text-base cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 fill-current shrink-0" />
              {lobbyStartLabel}
            </button>
          </div>
        </main>
      )}

      {/* STATE 3: QUESTION */}
      {room.status === 'question' && currentQuestion && (
        <main className="flex-1 max-w-4xl w-full mx-auto px-6 pt-3 pb-10 flex flex-col justify-between gap-8 min-w-0">
          <div className="space-y-6 min-w-0">
            <SegmentedProgress total={totalQuestions} currentIndex={room.currentQuestionIndex} />

            <div className="flex items-center justify-between gap-4">
              <p className="field-label tabular-nums">
                Question {room.currentQuestionIndex + 1} of {totalQuestions}
              </p>
              <CountdownTimer
                remainingSec={countdown.remainingSec}
                label={countdown.formatted}
                size="lg"
              />
            </div>

            <h1 className="font-display font-semibold text-2xl sm:text-4xl text-text leading-tight text-balance break-words pt-2">
              {currentQuestion.prompt}
            </h1>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-2">
              {currentQuestion.options.map((opt, idx) => (
                <div
                  key={idx}
                  className="bg-surface rounded-2xl border border-border px-5 py-4 flex items-center gap-4 min-w-0"
                >
                  <span
                    className={`w-9 h-9 rounded-full flex items-center justify-center font-display font-bold text-sm shrink-0 opt-badge-${idx % 4}`}
                  >
                    {OPTION_LETTERS[idx]}
                  </span>
                  <span className="font-display font-medium text-lg sm:text-xl text-text leading-snug min-w-0 flex-1 break-words">
                    {opt}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            {recentCheers.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-accent font-medium">
                {recentCheers.slice(0, 3).map((c) => {
                  const cheerTeamName =
                    c.playerTeam === 'A'
                      ? teamLabelA
                      : c.playerTeam === 'B'
                        ? teamLabelB
                        : null;
                  return (
                    <span
                      key={c.id}
                      className="inline-flex items-center gap-1 rounded-lg bg-accent-soft px-2.5 py-1 animate-bounce"
                    >
                      <span aria-hidden="true">👏</span>
                      <span>
                        {c.spectatorName} cheered for {c.playerName}
                        {cheerTeamName ? ` (${cheerTeamName})` : ''}
                      </span>
                    </span>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 pt-5 border-t border-border">
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium text-muted tabular-nums">
                  Answered · {totalAnswersCurrent} of {answeringPlayersCount}
                  {room.playMode === 'team' && room.spectatorCount > 0
                    ? ` · ${room.spectatorCount} watching`
                    : ''}
                </span>
              <div className="w-24 h-1.5 rounded-full bg-surface-2 overflow-hidden">
                <div
                  className="h-full bg-progress-grad transition-all duration-200"
                  style={{ width: `${answeredPct}%` }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => send({ type: 'host:end_game' })}
                className="btn-ghost px-3 h-11 text-sm cursor-pointer whitespace-nowrap"
              >
                End
              </button>
              <button
                type="button"
                onClick={() => send({ type: 'host:skip_question' })}
                className="btn-ghost inline-flex items-center gap-1.5 px-3.5 h-11 text-sm cursor-pointer whitespace-nowrap"
              >
                <SkipForward className="w-4 h-4" />
                Skip
              </button>
              <button
                type="button"
                onClick={() => send({ type: 'host:reveal_now' })}
                className="btn-primary px-6 h-[50px] text-base cursor-pointer whitespace-nowrap"
              >
                Lock answers
              </button>
            </div>
            </div>
          </div>
        </main>
      )}

      {/* STATE 4: REVEAL */}
      {room.status === 'reveal' && currentQuestion && (
        <main className="flex-1 max-w-4xl w-full mx-auto px-6 pt-3 pb-10 flex flex-col justify-between gap-8 min-w-0">
          <div className="space-y-6 min-w-0">
            <SegmentedProgress total={totalQuestions} currentIndex={room.currentQuestionIndex} />

            <div className="space-y-3 min-w-0">
              <p className="field-label tabular-nums">
                Question {room.currentQuestionIndex + 1} of {totalQuestions}
              </p>
              <h1 className="font-display font-semibold text-2xl sm:text-3xl text-text leading-tight text-balance break-words">
                {currentQuestion.prompt}
              </h1>
              <div className="inline-flex max-w-full items-start sm:items-center gap-2 rounded-[12px] bg-success-soft border border-success px-4 py-2 text-sm font-medium text-success">
                <Check className="w-4 h-4 stroke-[2.2] shrink-0 mt-0.5 sm:mt-0" />
                <span className="min-w-0 break-words">
                  {winningBannerText
                    ? `${isMajority ? 'Most picked:' : 'The answer was:'} ${winningBannerText}`
                    : 'No votes were cast.'}
                </span>
              </div>
            </div>

            {room.playMode === 'team' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-border">
                    <h2 className="field-label">Leaderboard</h2>
                  </div>
                  {room.leaderboard.length === 0 ? (
                    <p className="p-5 text-sm text-muted">No players in this room yet.</p>
                  ) : (
                    <div>
                      {room.leaderboard.slice(0, 5).map((entry) => (
                        <div
                          key={entry.id}
                          className="lb-row px-5 py-3.5 flex items-center justify-between gap-4"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="font-mono text-xs text-faint tabular-nums w-6 shrink-0">
                              {entry.rank}.
                            </span>
                            <span className="font-medium text-base text-text truncate">
                              {entry.name}
                            </span>
                            <CheerBadge burst={activeCheers[entry.id]} />
                          </div>
                          <span className="font-mono font-semibold text-base text-text tabular-nums shrink-0">
                            {entry.score}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {room.teamScores.length > 0 && (
                  <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-border">
                      <h2 className="field-label">Team score</h2>
                    </div>
                    <div className="divide-y divide-border">
                      {room.teamScores.map((team) => (
                        <div
                          key={team.team}
                          className="px-5 py-4 flex items-center justify-between gap-4"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-medium text-base text-text truncate">
                              {team.name}
                            </span>
                            <CheerBadge burst={activeTeamCheers[team.team]} compact />
                          </div>
                          <span className="text-base font-normal text-muted tabular-nums whitespace-nowrap shrink-0">
                            {team.total.toLocaleString()} · ({team.average} avg)
                          </span>
                        </div>
                      ))}
                    </div>
                    {isTeamTie && (
                      <p className="px-5 py-3 border-t border-border text-sm text-muted">
                        Dead even on average. Nobody saw that coming.
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-6 space-y-2.5 min-w-0">
                  <h2 className="field-label">Breakdown</h2>
                  {currentQuestion.options.map((opt, idx) => {
                    const isWinner = winningIndices.includes(idx);
                    const count = room.answerDistribution[idx] ?? 0;
                    const pct =
                      totalAnswersCurrent > 0
                        ? Math.round((count / totalAnswersCurrent) * 100)
                        : 0;
                    return (
                      <div
                        key={idx}
                        className={`rounded-2xl border px-4 py-3.5 min-w-0 space-y-2.5 ${
                          isWinner ? 'border-success bg-success-soft' : 'border-border bg-surface'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 min-w-0">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <span
                              className={`w-7 h-7 rounded-full flex items-center justify-center font-display font-bold text-xs shrink-0 ${
                                isWinner
                                  ? 'bg-success text-on-accent'
                                  : `opt-badge-${idx % 4}`
                              }`}
                            >
                              {isWinner ? (
                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                              ) : (
                                OPTION_LETTERS[idx]
                              )}
                            </span>
                            <span
                              className={`font-medium text-base break-words ${
                                isWinner ? 'text-success' : 'text-text'
                              }`}
                            >
                              {opt}
                            </span>
                          </div>
                          <span className="font-mono text-sm text-muted tabular-nums shrink-0">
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

                <div className="lg:col-span-6 bg-surface rounded-2xl border border-border overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-border flex items-baseline justify-between gap-2">
                    <h2 className="field-label">Leaderboard</h2>
                    {room.leaderboard.length > 0 && (
                      <span className="field-label tabular-nums">
                        Top {Math.min(room.leaderboard.length, 6)}
                      </span>
                    )}
                  </div>
                  {room.leaderboard.length === 0 ? (
                    <p className="p-5 text-sm text-muted">No players in this room yet.</p>
                  ) : (
                    <div>
                      {room.leaderboard.slice(0, 6).map((entry) => {
                        const rowTone =
                          entry.rank === 1
                            ? 'lb-row--1st'
                            : entry.rank === 2
                              ? 'lb-row--2nd'
                              : 'lb-row';
                        return (
                          <div
                            key={entry.id}
                            className={`${rowTone} px-5 py-3.5 flex items-center justify-between gap-4`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="font-mono text-xs text-faint tabular-nums w-6 shrink-0">
                                {entry.rank}.
                              </span>
                              <span className="font-medium text-base text-text truncate">
                                {entry.name}
                              </span>
                              <CheerBadge burst={activeCheers[entry.id]} />
                            </div>
                            <div className="flex items-baseline gap-2 shrink-0">
                              {entry.lastPoints > 0 && (
                                <span className="font-mono text-xs font-medium text-success tabular-nums">
                                  +{entry.lastPoints}
                                </span>
                              )}
                              <span className="font-mono font-semibold text-base text-text tabular-nums">
                                {entry.score}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-5 border-t border-border">
            {!isLastQuestion ? (
              <button
                type="button"
                onClick={() => send({ type: 'host:end_game' })}
                className="btn-ghost px-3 h-11 text-sm cursor-pointer whitespace-nowrap"
              >
                End round
              </button>
            ) : (
              <span className="text-sm text-muted">Final question revealed</span>
            )}

            <button
              type="button"
              onClick={() => {
                playTap();
                send({ type: isLastQuestion ? 'host:end_game' : 'host:next_question' });
              }}
              className="btn-primary px-7 h-[50px] text-base cursor-pointer whitespace-nowrap"
            >
              {isLastQuestion ? 'See results' : 'Next question'}
            </button>
          </div>
        </main>
      )}

      {/* STATE 5: FINISHED / PODIUM */}
      {room.status === 'finished' && (
        <main className="flex-1 flex flex-col min-w-0">
          <ConfettiBurst triggerKey={`host-finished-${room.roundNumber}`} count={96} />
          <section className="pt-6 pb-4 px-6 text-center">
            <div className="max-w-3xl mx-auto space-y-2 min-w-0">
              <p className="field-label break-words">
                {room.title} · Room {room.code}
              </p>

              {room.playMode === 'team' && teamLeader && teamTrailer ? (
                isTeamTie ? (
                  <>
                    <h1 className="font-display font-semibold text-3xl sm:text-[44px] tracking-tight text-text leading-tight">
                      Dead even. Both teams on {teamLeader.average} avg.
                    </h1>
                    <p className="text-base text-muted">Nobody saw that coming.</p>
                  </>
                ) : (
                  <>
                    <h1 className="font-display font-semibold text-3xl sm:text-[44px] tracking-tight text-text leading-tight">
                      🏆 {teamLeader.name} take it.
                    </h1>
                    <p className="text-base text-muted tabular-nums">
                      {teamLeader.average} avg · {teamTrailer.name} {teamTrailer.average} avg
                    </p>
                    <p className="text-sm text-muted">
                      {teamTrailer.name}, there&apos;s always next round.
                    </p>
                  </>
                )
              ) : (
                <>
                  <h1 className="font-display font-semibold text-3xl sm:text-[44px] tracking-tight text-text leading-tight">
                    That&apos;s a wrap.
                  </h1>
                  <p className="text-base text-muted max-w-xl mx-auto break-words">
                    {finishedSubtitle}
                  </p>
                </>
              )}
            </div>
          </section>

          <div className="max-w-3xl w-full mx-auto px-6 py-8 space-y-8 flex-1 min-w-0">
            {room.playMode === 'team' ? (
              <div className="space-y-4">
                <h2 className="field-label">Individual top 3</h2>
                <PodiumDisplay entries={room.leaderboard} large />
              </div>
            ) : (
              <PodiumDisplay entries={room.leaderboard} large />
            )}

            {room.leaderboard.length > 0 && (
              <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                <div className="px-5 py-3.5 border-b border-border">
                  <h2 className="field-label">Full scoreboard</h2>
                </div>
                <div>
                  {room.leaderboard.map((entry) => {
                    const rowTone =
                      entry.rank === 1
                        ? 'lb-row--1st'
                        : entry.rank === 2
                          ? 'lb-row--2nd'
                          : 'lb-row';
                    return (
                      <div
                        key={entry.id}
                        className={`${rowTone} px-5 py-3.5 flex items-center justify-between gap-4`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono text-xs text-faint w-7 tabular-nums shrink-0">
                            {entry.rank}.
                          </span>
                          <span className="font-medium text-base text-text truncate">
                            {entry.name}
                          </span>
                          <CheerBadge burst={activeCheers[entry.id]} />
                        </div>
                        <span className="font-mono font-medium text-base text-text tabular-nums shrink-0">
                          {entry.score} pts
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2.5 pt-2">
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    send({ type: 'host:play_again' });
                  }}
                  className="btn-primary inline-flex items-center justify-center gap-2 px-7 h-[52px] text-base cursor-pointer max-w-full"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span>Rematch</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowShareModal(true)}
                  className="btn-secondary inline-flex items-center justify-center gap-2 px-6 h-[52px] text-base cursor-pointer max-w-full"
                >
                  <Share2 className="w-4 h-4 shrink-0" />
                  <span>Share results</span>
                </button>
                <button
                  type="button"
                  onClick={() => send({ type: 'host:edit_questions' })}
                  className="btn-secondary px-6 h-[52px] text-base cursor-pointer max-w-full"
                >
                  Pick new questions
                </button>
                <button
                  type="button"
                  onClick={handleCreateAnother}
                  className="btn-ghost px-5 h-[52px] text-sm cursor-pointer whitespace-nowrap"
                >
                  New room link
                </button>
              </div>
              <p className="text-xs text-faint text-center">
                Rematch &amp; Pick new questions keep the same link and ask players to tap I&apos;m
                in.
              </p>
            </div>
          </div>

          {showShareModal && hostSharePayload && (
            <ShareResultModal
              payload={hostSharePayload}
              onClose={() => setShowShareModal(false)}
            />
          )}
        </main>
      )}
    </div>
  );
}
