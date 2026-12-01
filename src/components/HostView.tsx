import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Link2,
  Play,
  RotateCcw,
  SkipForward,
  Trash2,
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
import { isSoundMuted, playFanfare, playReveal, playTap, setSoundMuted } from '../lib/sound';
import { useCountdown } from '../lib/useCountdown';
import { useRoomSocket } from '../lib/useRoomSocket';
import { ConfettiBurst } from './ConfettiBurst';
import { LobbyCanvas } from './LobbyCanvas';
import { QuestionEditor } from './QuestionEditor';
import {
  CountdownTimer,
  MascotIllustration,
  PodiumDisplay,
  SegmentedProgress,
} from './QuizGraphics';

interface HostViewProps {
  hostToken: string;
  onExitHome: () => void;
  onNewGame: (newHostToken: string) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

function formatNameList(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

function getHostStateClasses(status: RoomStatus): string {
  return status === 'finished' ? 'bg-podium' : 'bg-bg';
}

export function HostView({ hostToken, onExitHome, onNewGame }: HostViewProps) {
  const [room, setRoom] = useState<HostRoomView | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [closedMsg, setClosedMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);
  const [showPlayerList, setShowPlayerList] = useState(false);
  const [shareInfo, setShareInfo] = useState(() => getShareUrlInfo());
  const [editingShareUrl, setEditingShareUrl] = useState(false);
  const [shareUrlInput, setShareUrlInput] = useState('');
  const [shareUrlError, setShareUrlError] = useState<string | null>(null);
  const [muted, setMuted] = useState(() => isSoundMuted());
  const prevStatusRef = useRef<string | null>(null);

  const handleWSMessage = useCallback((msg: WSServerMessage) => {
    if (msg.type === 'host:state') {
      setRoom(msg.payload);
      setErrorMsg(null);
      saveHostSession({ code: msg.payload.code, hostToken: msg.payload.hostToken });

      if (prevStatusRef.current !== msg.payload.status) {
        if (msg.payload.status === 'reveal') playReveal(true);
        if (msg.payload.status === 'finished') playFanfare();
        prevStatusRef.current = msg.payload.status;
      }
    } else if (msg.type === 'error') {
      setErrorMsg(msg.message);
    } else if (msg.type === 'room:closed') {
      clearHostSession();
      setClosedMsg(msg.message);
    }
  }, []);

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
    setConfirmKickId(null);
    setConfirmCancel(false);
    setShowPlayerList(false);
  }, [room?.status]);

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
      <div className="min-h-screen bg-bg text-text flex items-center justify-center p-6">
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

  if (!room) {
    return (
      <div className="min-h-screen bg-bg text-text flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <MascotIllustration className="w-28 h-28 mx-auto" />
          <p className="font-display font-bold text-lg text-text">Setting things up…</p>
        </div>
      </div>
    );
  }

  const totalQuestions = room.questions.length;
  const isLastQuestion = room.currentQuestionIndex >= totalQuestions - 1;
  const totalAnswersCurrent = room.answeredPlayerIds.length;
  const totalPlayers = room.players.length;

  const teamAPlayers = room.players.filter((p) => p.team === 'A');
  const teamBPlayers = room.players.filter((p) => p.team === 'B');
  const unassignedPlayers = room.players.filter((p) => p.team === null);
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

  const cannotStartLobby =
    totalQuestions < 10 ||
    totalPlayers === 0 ||
    (room.playMode === 'team' && (teamAPlayers.length === 0 || teamBPlayers.length === 0));

  const lobbyStartLabel =
    room.playMode === 'team' && (teamAPlayers.length === 0 || teamBPlayers.length === 0)
      ? totalPlayers === 0
        ? 'Needs 1+ player'
        : 'Start round (needs both teams)'
      : totalPlayers === 0
        ? 'Needs 1+ player'
        : 'Start round';

  const lobbyCountMessage =
    totalPlayers === 0
      ? 'Nobody yet. Share the code.'
      : totalPlayers <= 2
        ? 'A couple in. More coming?'
        : 'Good crowd. Start whenever.';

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
    return `Here's how this round finished. ${topWinners[0].name} takes it with ${topScore} pts.`;
  })();

  return (
    <div className={`min-h-screen text-text flex flex-col ${getHostStateClasses(room.status)}`}>
      {/* Compact Host Top Bar */}
      <header className="w-full border-b border-border bg-surface">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onExitHome}
              className="font-display font-bold text-base sm:text-lg tracking-tight text-text hover:text-muted transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              noggin
            </button>
            <span className="font-mono text-xs font-medium text-faint tabular-nums whitespace-nowrap shrink-0">
              {room.code}
            </span>
            {room.title && room.status !== 'setup' && (
              <span className="hidden md:inline text-sm text-muted truncate min-w-0">
                · {room.title}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute game sounds' : 'Mute game sounds'}
              className="btn-secondary w-9 h-9 flex items-center justify-center cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onExitHome}
              className="btn-ghost px-3 h-9 text-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              Home
            </button>
          </div>
        </div>
      </header>

      {(wsStatus === 'reconnecting' || wsStatus === 'closed') && (
        <div className="bg-surface border-b border-warning px-4 py-2 text-center text-xs font-medium text-warning">
          Hold on — reconnecting… Your spot&apos;s saved.
        </div>
      )}

      {errorMsg && (
        <div className="bg-surface border-b border-danger px-4 py-2 text-center text-xs font-medium text-danger break-words">
          {errorMsg}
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
            questions={room.questions}
            onTitleChange={(nextTitle: string) =>
              send({ type: 'host:set_title', title: nextTitle })
            }
            onPlayModeChange={(playMode, teamAName, teamBName) =>
              send({ type: 'host:set_play_mode', playMode, teamAName, teamBName })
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
        <main className="flex-1 flex flex-col min-w-0">
          <section className="border-b border-border bg-surface py-6 sm:py-8 px-6">
            <div className="max-w-4xl mx-auto text-center space-y-4 min-w-0">
              <div className="space-y-1.5 min-w-0">
                <p className="field-label">Room code</p>
                <p className="text-sm text-muted break-words">
                  Share this with everyone. Join on phones at{' '}
                  <span className="font-mono text-text break-all">{shareInfo.effectiveHost}</span>
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4 max-w-full">
                <button
                  type="button"
                  onClick={copyCode}
                  title="Tap to copy room code"
                  className="room-code text-[38px] sm:text-[44px] px-8 py-5 leading-none tabular-nums select-all cursor-pointer hover:border-faint transition-colors"
                >
                  {room.code}
                </button>
                <div className="flex flex-wrap justify-center sm:flex-col gap-2">
                  <button
                    type="button"
                    onClick={copyCode}
                    className="btn-secondary inline-flex items-center justify-center gap-1.5 px-4 h-10 text-xs cursor-pointer whitespace-nowrap"
                  >
                    {copiedCode ? (
                      <Check className="w-3.5 h-3.5 text-success" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedCode ? 'Copied code' : 'Copy code'}
                  </button>
                  <button
                    type="button"
                    onClick={copyJoinLink}
                    className="btn-secondary inline-flex items-center justify-center gap-1.5 px-4 h-10 text-xs cursor-pointer whitespace-nowrap"
                  >
                    {copiedLink ? (
                      <Check className="w-3.5 h-3.5 text-success" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    {copiedLink ? 'Copied join link' : 'Copy join link'}
                  </button>
                </div>
              </div>

              <p className="text-sm text-muted tabular-nums break-words">
                {room.title} · {totalQuestions} questions
              </p>

              {(shareInfo.isDevPreview || shareInfo.isLocalhost || shareInfo.customOrigin) && (
                <div className="max-w-xl mx-auto pt-1 space-y-2">
                  <p className="text-xs text-muted leading-relaxed">
                    {shareInfo.isDevPreview ? (
                      <>
                        Using public join link instead of the private preview URL. For other phones
                        to join live, open the{' '}
                        <a
                          href={shareInfo.effectiveOrigin}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-text underline underline-offset-2"
                        >
                          public app link
                        </a>{' '}
                        to host, or{' '}
                      </>
                    ) : (
                      <>
                        Join links point to{' '}
                        <span className="font-mono text-text">{shareInfo.effectiveHost}</span>.{' '}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setShareUrlInput(shareInfo.customOrigin ?? shareInfo.effectiveOrigin);
                        setShareUrlError(null);
                        setEditingShareUrl((prev) => !prev);
                      }}
                      className="font-medium text-text underline underline-offset-2 cursor-pointer"
                    >
                      {editingShareUrl ? 'cancel' : 'change join URL'}
                    </button>
                    {shareInfo.customOrigin && !editingShareUrl && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          onClick={() => {
                            clearCustomOrigin();
                            setShareInfo(getShareUrlInfo());
                          }}
                          className="font-medium text-muted hover:text-text underline underline-offset-2 cursor-pointer"
                        >
                          reset
                        </button>
                      </>
                    )}
                  </p>

                  {editingShareUrl && (
                    <form
                      onSubmit={handleSaveCustomShareUrl}
                      className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2"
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
                        className="flex-1 min-w-0 h-10 rounded-[12px] border border-border bg-bg px-3 text-xs font-mono text-text placeholder:text-faint focus:outline-none focus:border-text"
                      />
                      <button
                        type="submit"
                        className="btn-secondary px-4 h-10 text-xs cursor-pointer whitespace-nowrap"
                      >
                        Save link
                      </button>
                    </form>
                  )}
                  {shareUrlError && (
                    <p className="text-xs font-medium text-danger" role="alert">
                      {shareUrlError}
                    </p>
                  )}
                </div>
              )}
            </div>
          </section>

          <div className="max-w-4xl w-full mx-auto px-6 py-6 sm:py-8 flex-1 flex flex-col gap-6 min-w-0">
            {room.playMode === 'team' ? (
              <div className="space-y-6">
                {hasSoloTeam && (
                  <div className="rounded-2xl border border-warning bg-surface px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {[
                    {
                      teamId: 'A' as const,
                      label: teamLabelA,
                      otherLabel: teamLabelB,
                      members: teamAPlayers,
                    },
                    {
                      teamId: 'B' as const,
                      label: teamLabelB,
                      otherLabel: teamLabelA,
                      members: teamBPlayers,
                    },
                  ].map((group) => (
                    <div key={group.teamId} className="space-y-2 min-w-0">
                      <h2 className="font-display font-semibold text-base text-text tabular-nums">
                        {group.label} · {group.members.length}
                      </h2>
                      <div className="divide-y divide-border border-t border-b border-border bg-surface rounded-2xl border-x overflow-hidden">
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
                                {!p.connected && (
                                  <span className="text-xs text-warning shrink-0">
                                    · Reconnecting
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  title={`Move to ${group.otherLabel}`}
                                  aria-label={`Move to ${group.otherLabel}`}
                                  onClick={() =>
                                    send({ type: 'host:swap_player_team', playerId: p.id })
                                  }
                                  className="w-8 h-8 rounded-lg flex items-center justify-center text-muted hover:text-text cursor-pointer"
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
                      </div>
                    </div>
                  ))}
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
              <div className="space-y-3 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display font-semibold text-base text-text flex items-center gap-2 tabular-nums">
                    <Users className="w-4 h-4 text-muted shrink-0" />
                    <span>Players · {totalPlayers}</span>
                  </h2>
                  <span className="text-sm text-muted">{lobbyCountMessage}</span>
                </div>

                <LobbyCanvas
                  players={room.players}
                  canKick
                  onKickPlayer={(playerId) => send({ type: 'host:kick_player', playerId })}
                  heightClassName={
                    totalPlayers > 30 ? 'h-[260px] sm:h-[360px]' : 'h-[220px] sm:h-[290px]'
                  }
                  subtitle={`Pass around ${room.code} or tap Copy join link above.`}
                />
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-5 border-t border-border">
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

              <div className="flex flex-col items-stretch sm:items-end gap-1.5">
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
                {!cannotStartLobby && (
                  <span className="text-xs text-faint sm:text-right">Ready when you are.</span>
                )}
              </div>
            </div>

            {room.playMode === 'individual' && totalPlayers > 0 && (
              <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowPlayerList((prev) => !prev)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-2 text-sm font-medium text-muted hover:text-text transition-colors cursor-pointer"
                >
                  <span className="tabular-nums">
                    {showPlayerList ? 'Hide player list' : `Show player list (${totalPlayers})`}
                  </span>
                  {showPlayerList ? (
                    <ChevronUp className="w-4 h-4 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0" />
                  )}
                </button>

                {showPlayerList && (
                  <ul className="max-h-44 overflow-y-auto divide-y divide-border border-t border-border">
                    {room.players.map((p, idx) => {
                      const isConfirming = confirmKickId === p.id;
                      return (
                        <li
                          key={p.id}
                          className="px-4 py-2.5 flex items-center justify-between gap-3 min-w-0 text-sm"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono text-xs text-faint tabular-nums w-6 shrink-0">
                              {idx + 1}.
                            </span>
                            <span className="font-medium text-text truncate">{p.name}</span>
                            {!p.connected && (
                              <span className="text-xs text-warning font-medium shrink-0">
                                · Reconnecting
                              </span>
                            )}
                          </div>
                          {isConfirming ? (
                            <button
                              type="button"
                              onClick={() => {
                                send({ type: 'host:kick_player', playerId: p.id });
                                setConfirmKickId(null);
                              }}
                              className="px-2.5 py-1 rounded-lg border border-danger text-danger text-xs font-medium shrink-0 cursor-pointer"
                            >
                              Confirm remove
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmKickId(p.id)}
                              aria-label={`Remove ${p.name}`}
                              className="w-7 h-7 rounded-lg flex items-center justify-center text-faint hover:text-danger shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        </main>
      )}

      {/* STATE 3: QUESTION (identical to individual mode — no mid-round team scores) */}
      {room.status === 'question' && currentQuestion && (
        <main className="flex-1 flex flex-col min-w-0">
          <section className="border-b border-border bg-surface pt-6 pb-6 px-6">
            <div className="max-w-4xl mx-auto space-y-5 min-w-0">
              <SegmentedProgress total={totalQuestions} currentIndex={room.currentQuestionIndex} />

              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 min-w-0">
                <div className="text-center sm:text-left min-w-0 w-full">
                  <p className="field-label tabular-nums">
                    Question {room.currentQuestionIndex + 1} of {totalQuestions}
                  </p>
                  <h1 className="font-display font-semibold text-2xl sm:text-4xl text-text mt-2 leading-tight text-balance break-words">
                    {currentQuestion.prompt}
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

          <div className="max-w-4xl w-full mx-auto px-6 py-8 flex-1 flex flex-col justify-between gap-8 min-w-0">
            <div className="space-y-6 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-4 bg-surface rounded-2xl border border-border px-5 py-3.5">
                <span className="text-sm font-medium text-text tabular-nums">
                  Answered · {totalAnswersCurrent} of {totalPlayers}
                </span>
                <div className="flex-1 min-w-[120px] max-w-xs h-2 rounded-full bg-surface-2 overflow-hidden">
                  <div
                    className="h-full bg-text transition-all duration-200"
                    style={{
                      width: `${totalPlayers > 0 ? Math.round((totalAnswersCurrent / totalPlayers) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {currentQuestion.options.map((opt, idx) => (
                  <div
                    key={idx}
                    className="bg-surface rounded-2xl border border-border px-5 py-4 flex items-center gap-4 min-w-0"
                  >
                    <span className="w-9 h-9 rounded-full bg-surface-2 border border-border text-muted flex items-center justify-center font-display font-semibold text-sm shrink-0">
                      {OPTION_LETTERS[idx]}
                    </span>
                    <span className="font-display font-medium text-lg sm:text-xl text-text leading-snug min-w-0 flex-1 break-words">
                      {opt}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-5 border-t border-border">
              <button
                type="button"
                onClick={() => send({ type: 'host:end_game' })}
                className="btn-ghost px-3 h-11 text-sm cursor-pointer whitespace-nowrap"
              >
                End round
              </button>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => send({ type: 'host:skip_question' })}
                  className="btn-ghost inline-flex items-center gap-2 px-4 h-11 text-sm cursor-pointer whitespace-nowrap"
                >
                  <SkipForward className="w-4 h-4" />
                  Skip question
                </button>
                <div className="flex flex-col items-end gap-1">
                  <button
                    type="button"
                    onClick={() => send({ type: 'host:reveal_now' })}
                    className="btn-primary px-7 h-[52px] text-base cursor-pointer whitespace-nowrap"
                  >
                    Lock answers
                  </button>
                  <span className="text-xs text-faint">
                    Skip the wait — lock it and reveal.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* STATE 4: REVEAL */}
      {room.status === 'reveal' && currentQuestion && (
        <main className="flex-1 flex flex-col min-w-0">
          <section className="border-b border-border bg-surface pt-6 pb-6 px-6">
            <div className="max-w-4xl mx-auto space-y-3 min-w-0">
              <SegmentedProgress total={totalQuestions} currentIndex={room.currentQuestionIndex} />
              <p className="field-label tabular-nums">
                Question {room.currentQuestionIndex + 1} of {totalQuestions}
              </p>
              <h1 className="font-display font-semibold text-2xl sm:text-3xl text-text leading-tight text-balance break-words">
                {currentQuestion.prompt}
              </h1>
              <div className="inline-flex max-w-full items-start sm:items-center gap-2 rounded-[14px] bg-surface border border-success px-4 py-2 text-sm font-medium text-success">
                <Check className="w-4 h-4 stroke-[2] shrink-0 mt-0.5 sm:mt-0" />
                <span className="min-w-0 break-words">
                  {winningBannerText
                    ? `${isMajority ? 'Most picked:' : 'The answer was:'} ${winningBannerText}`
                    : 'No votes were cast.'}
                </span>
              </div>
            </div>
          </section>

          <div className="max-w-4xl w-full mx-auto px-6 py-8 flex-1 flex flex-col justify-between gap-8 min-w-0">
            {room.playMode === 'team' ? (
              <div className="space-y-6">
                {/* Team Reveal: ONLY Individual Leaderboard (top 5) + text-only Team score */}
                <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                  <div className="px-5 py-4 border-b border-border">
                    <h2 className="font-display font-semibold text-lg text-text">Leaderboard</h2>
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
                    <div className="px-5 py-4 border-b border-border">
                      <h2 className="font-display font-semibold text-lg text-text">Team score</h2>
                    </div>
                    <div className="divide-y divide-border">
                      {room.teamScores.map((team) => (
                        <div
                          key={team.team}
                          className="px-5 py-4 flex items-center justify-between gap-4"
                        >
                          <span className="font-medium text-base text-text truncate">
                            {team.name}
                          </span>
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
                {/* Distribution & Winning Option(s) */}
                <div className="lg:col-span-6 space-y-3 min-w-0">
                  <h2 className="field-label mb-1">Answer breakdown</h2>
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
                        className={`rounded-2xl border p-4 bg-surface min-w-0 ${
                          isWinner ? 'border-success' : 'border-border'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 min-w-0">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <span
                              className={`w-8 h-8 rounded-full border flex items-center justify-center font-display font-semibold text-xs shrink-0 ${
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
                            <div className="min-w-0 flex-1">
                              <p
                                className={`font-medium text-base break-words ${
                                  isWinner ? 'text-success' : 'text-text'
                                }`}
                              >
                                {opt}
                              </p>
                              {isWinner && (
                                <p className="text-xs font-medium text-success">
                                  {isMajority ? 'Majority choice' : 'Correct answer'}
                                </p>
                              )}
                            </div>
                          </div>
                          <span className="font-mono text-sm text-muted tabular-nums shrink-0">
                            {count} ({pct}%)
                          </span>
                        </div>
                        <div className="mt-2.5 h-1.5 rounded-full bg-surface-2 overflow-hidden">
                          <div
                            className={`h-full ${isWinner ? 'bg-success' : 'bg-faint/40'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Leaderboard */}
                <div className="lg:col-span-6 bg-surface rounded-2xl border border-border overflow-hidden">
                  <div className="px-5 py-4 border-b border-border flex items-baseline justify-between gap-2">
                    <h2 className="font-display font-semibold text-lg text-text">Leaderboard</h2>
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
                            </div>
                            <div className="text-right shrink-0">
                              <p className="font-mono font-semibold text-base text-text tabular-nums leading-none">
                                {entry.score}
                              </p>
                              {entry.lastPoints > 0 && (
                                <p className="font-mono text-xs font-medium text-success tabular-nums mt-1">
                                  +{entry.lastPoints}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-5 border-t border-border">
              {!isLastQuestion ? (
                <button
                  type="button"
                  onClick={() => send({ type: 'host:end_game' })}
                  className="btn-ghost px-3 h-11 text-sm cursor-pointer whitespace-nowrap"
                >
                  End round early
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
                className="btn-primary px-8 h-[52px] text-base cursor-pointer whitespace-nowrap"
              >
                {isLastQuestion ? 'See results' : 'Next question'}
              </button>
            </div>
          </div>
        </main>
      )}

      {/* STATE 5: FINISHED / PODIUM */}
      {room.status === 'finished' && (
        <main className="flex-1 flex flex-col min-w-0">
          <ConfettiBurst triggerKey={`host-finished-${room.roundNumber}`} count={96} />
          <section className="pt-10 pb-4 px-6 text-center">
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
              <div className="border-t border-border pt-6 space-y-4">
                <h2 className="field-label">Individual top 3</h2>
                <PodiumDisplay entries={room.leaderboard} large />
              </div>
            ) : (
              <PodiumDisplay entries={room.leaderboard} large />
            )}

            {room.leaderboard.length > 0 && (
              <div className="border-t border-border pt-6">
                <div className="bg-surface rounded-2xl border border-border overflow-hidden">
                  <div className="px-5 py-4 border-b border-border">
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
                          </div>
                          <span className="font-mono font-medium text-base text-text tabular-nums shrink-0">
                            {entry.score} pts
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  playTap();
                  send({ type: 'host:play_again' });
                }}
                className="btn-primary inline-flex items-center justify-center gap-2 px-7 h-[52px] text-base cursor-pointer max-w-full"
              >
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span>Play again — same questions</span>
              </button>
              <button
                type="button"
                onClick={() => send({ type: 'host:edit_questions' })}
                className="btn-secondary px-6 h-[52px] text-base cursor-pointer max-w-full"
              >
                Edit questions &amp; replay
              </button>
              <button
                type="button"
                onClick={handleCreateAnother}
                className="btn-ghost px-5 h-[52px] text-sm cursor-pointer whitespace-nowrap"
              >
                New round
              </button>
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
