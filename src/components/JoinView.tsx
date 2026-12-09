import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Clock } from 'lucide-react';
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
  getSpectatorSession,
  savePlayerSession,
  saveSpectatorSession,
} from '../lib/storage';
import { useTargetCountdown } from '../lib/useCountdown';
import type { ParticipantRole, TeamId } from '../shared/types';
import { GameUnderwayView } from './GameUnderwayView';

interface JoinViewProps {
  initialCode?: string;
  onBack: () => void;
  onNavigatePlay: (code: string) => void;
  onNavigateWatch: (code: string) => void;
}

export function JoinView({
  initialCode = '',
  onBack,
  onNavigatePlay,
  onNavigateWatch,
}: JoinViewProps) {
  const [roomCode, setRoomCode] = useState(initialCode.toUpperCase());
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<ParticipantRole>('player');
  const [roomInfo, setRoomInfo] = useState<RoomCheckResult | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<TeamId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [underwayInfo, setUnderwayInfo] = useState<GameUnderwayInfo | null>(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    const cleanCode = roomCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (cleanCode.length < 5 || cleanCode.length > 6) {
      setRoomInfo(null);
      setSelectedTeam(null);
      setUnderwayInfo(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      checkRoom(cleanCode).then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setRoomInfo(res.room);
          if (res.room.playMode !== 'team') {
            setSelectedTeam(null);
            setRole('player');
          }
          const existingPlayer = getPlayerSession(cleanCode);
          if (role === 'player' && !res.room.canJoin && !existingPlayer) {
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
        } else {
          setRoomInfo(null);
          setSelectedTeam(null);
          setUnderwayInfo(null);
        }
      });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [roomCode, role]);

  const lobbyCountdown = useTargetCountdown({
    targetAt: roomInfo?.lobbyClosesAt ?? null,
    totalDurationSec: roomInfo?.lobbyTimerDurationSec ?? null,
    serverNow: roomInfo?.serverNow ?? Date.now(),
    active: Boolean(roomInfo?.canJoin && roomInfo?.lobbyClosesAt),
  });

  if (underwayInfo && role === 'player') {
    return (
      <GameUnderwayView
        info={underwayInfo}
        onWatchLive={
          underwayInfo.playMode === 'team'
            ? () => {
                setUnderwayInfo(null);
                setRole('spectator');
                setErrorMsg(null);
              }
            : undefined
        }
        onTryAnotherCode={() => {
          setUnderwayInfo(null);
          setRoomInfo(null);
          setRoomCode('');
          setErrorMsg(null);
        }}
        onExitHome={onBack}
      />
    );
  }

  const isTeamRoom = roomInfo?.playMode === 'team';
  const effectiveRole: ParticipantRole = isTeamRoom ? role : 'player';
  const teamMissing = Boolean(isTeamRoom && !selectedTeam);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = roomCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const cleanName = displayName.trim();

    if (!cleanCode || !cleanName) {
      setErrorMsg('We need both a code and a name to get you in.');
      return;
    }

    if (cleanCode.length < 5 || cleanCode.length > 6) {
      setErrorMsg("That code didn't work. Double-check with the host — codes are 5–6 letters.");
      return;
    }

    setJoining(true);
    setErrorMsg(null);
    try {
      let currentInfo = roomInfo;
      if (!currentInfo || currentInfo.code !== cleanCode) {
        const checked = await checkRoom(cleanCode);
        if (!checked.ok) {
          setErrorMsg(
            checked.error ||
              "That code didn't work. Double-check with the host — codes are 5–6 letters.",
          );
          setJoining(false);
          return;
        }
        currentInfo = checked.room;
        setRoomInfo(currentInfo);
        if (currentInfo.playMode !== 'team') {
          setRole('player');
          setSelectedTeam(null);
        }
      }

      const submitRole: ParticipantRole = currentInfo.playMode === 'team' ? role : 'player';

      if (submitRole === 'spectator') {
        if (!selectedTeam) {
          setErrorMsg('Pick which team you are cheering for.');
          setJoining(false);
          return;
        }
        const existingSpectator = getSpectatorSession(cleanCode);
        const data = await joinRoom(cleanCode, {
          name: cleanName.slice(0, 16),
          role: 'spectator',
          team: selectedTeam,
          existingSpectatorId:
            existingSpectator &&
            existingSpectator.name.toLowerCase() === cleanName.toLowerCase()
              ? existingSpectator.spectatorId
              : undefined,
        });
        if (!data.spectatorId) {
          setErrorMsg('Could not join to cheer. Try again.');
          setJoining(false);
          return;
        }
        clearPlayerSession(cleanCode);
        saveSpectatorSession({
          code: data.code,
          spectatorId: data.spectatorId,
          name: data.name,
        });
        onNavigateWatch(data.code);
        return;
      }

      const existing = getPlayerSession(cleanCode);
      if (!currentInfo.canJoin && !existing) {
        setUnderwayInfo({
          code: currentInfo.code,
          roomTitle: currentInfo.title,
          roomStatus: currentInfo.status,
          playMode: currentInfo.playMode,
          currentQuestionNumber: currentInfo.currentQuestionNumber,
          totalQuestions: currentInfo.totalQuestions,
          playersCount: currentInfo.playersCount,
          lobbyEntryLocked: currentInfo.lobbyEntryLocked,
        });
        setJoining(false);
        return;
      }

      if (currentInfo.playMode === 'team' && !selectedTeam) {
        setErrorMsg('Pick a team first.');
        setJoining(false);
        return;
      }

      const data = await joinRoom(cleanCode, {
        name: cleanName.slice(0, 16),
        role: 'player',
        existingPlayerId:
          existing && existing.name.toLowerCase() === cleanName.toLowerCase()
            ? existing.playerId
            : undefined,
        team: currentInfo.playMode === 'team' ? (selectedTeam ?? undefined) : undefined,
      });
      if (!data.playerId) {
        setErrorMsg('Could not join room. Try again.');
        setJoining(false);
        return;
      }
      clearSpectatorSession(cleanCode);
      savePlayerSession({ code: data.code, playerId: data.playerId, name: data.name });
      onNavigatePlay(data.code);
    } catch (err) {
      if (err instanceof ApiRequestError && err.gameUnderway && role === 'player') {
        setUnderwayInfo(err.gameUnderway);
        setJoining(false);
        return;
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "That didn't go through. Check your connection and try again.",
      );
      setJoining(false);
    }
  };

  return (
    <div className="min-h-screen bg-ambient text-text flex flex-col">
      <header className="max-w-md w-full mx-auto px-6 py-6">
        <button
          type="button"
          onClick={onBack}
          className="btn-ghost inline-flex items-center gap-1.5 text-sm -ml-2 px-2 py-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
      </header>

      <main className="flex-1 max-w-md w-full mx-auto px-6 pb-12 pt-2 flex flex-col">
        <div className="space-y-6">
          <div className="space-y-1">
            <h1 className="font-display font-semibold text-[28px] tracking-tight text-text leading-tight">
              Got a room code?
            </h1>
            <p className="text-sm text-muted">
              Enter the room code from the host&apos;s screen.
            </p>
          </div>

          {roomInfo?.canJoin && roomInfo.lobbyClosesAt && (
            <div className="rounded-2xl border border-border bg-surface p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-accent">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>{roomInfo.title} · Doors close in</span>
                </span>
                <span className="font-mono font-bold text-sm text-text tabular-nums">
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

          <form onSubmit={handleSubmit} className="card p-5 sm:p-6 space-y-4">
            {isTeamRoom && (
              <div className="grid grid-cols-2 gap-1 p-1 rounded-[12px] bg-surface-2">
                <button
                  type="button"
                  onClick={() => {
                    setRole('player');
                    setErrorMsg(null);
                  }}
                  className={`h-9 rounded-[9px] text-xs font-semibold transition-colors cursor-pointer ${
                    effectiveRole === 'player'
                      ? 'bg-surface text-text'
                      : 'text-muted hover:text-text'
                  }`}
                >
                  Play for team
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRole('spectator');
                    setUnderwayInfo(null);
                    setErrorMsg(null);
                  }}
                  className={`h-9 rounded-[9px] text-xs font-semibold transition-colors cursor-pointer ${
                    effectiveRole === 'spectator'
                      ? 'bg-surface text-text'
                      : 'text-muted hover:text-text'
                  }`}
                >
                  Cheer for team
                </button>
              </div>
            )}

            <div>
              <label htmlFor="join-code" className="field-label block mb-2">
                Room code
              </label>
              <input
                id="join-code"
                type="text"
                maxLength={6}
                autoFocus
                autoComplete="off"
                value={roomCode}
                onChange={(e) => {
                  setRoomCode(e.target.value.toUpperCase());
                  setErrorMsg(null);
                }}
                placeholder="ABC12"
                className="w-full h-12 rounded-[14px] border border-border focus:border-accent focus:outline-none bg-bg px-4 font-mono font-bold text-lg tracking-[0.1em] uppercase text-text placeholder:text-faint tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="join-name" className="field-label block mb-2">
                Your name
              </label>
              <input
                id="join-name"
                type="text"
                maxLength={16}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={effectiveRole === 'spectator' ? 'e.g. Ada' : 'e.g. Sam'}
                className="w-full h-12 rounded-[14px] border border-border focus:border-accent focus:outline-none bg-bg px-4 text-base text-text placeholder:text-faint"
              />
            </div>

            {isTeamRoom && roomInfo && (
              <div className="space-y-2 pt-1">
                <span className="field-label block">Which team?</span>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTeam('A');
                      setErrorMsg(null);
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
                      setErrorMsg(null);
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
                {teamMissing && (
                  <p className="text-xs text-faint">pick a team first</p>
                )}
              </div>
            )}

            {errorMsg && (
              <p className="text-sm font-medium text-danger" role="alert">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={joining || teamMissing}
              className="btn-primary w-full h-[52px] text-base flex items-center justify-center gap-2 cursor-pointer mt-2"
            >
              {joining
                ? 'Setting things up…'
                : effectiveRole === 'spectator'
                  ? 'Join & cheer'
                  : 'Let me in'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
