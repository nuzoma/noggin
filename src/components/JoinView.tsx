import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { checkRoom, joinRoom, type RoomCheckResult } from '../lib/api';
import { getPlayerSession, savePlayerSession } from '../lib/storage';
import type { TeamId } from '../shared/types';

interface JoinViewProps {
  initialCode?: string;
  onBack: () => void;
  onNavigatePlay: (code: string) => void;
}

export function JoinView({
  initialCode = '',
  onBack,
  onNavigatePlay,
}: JoinViewProps) {
  const [roomCode, setRoomCode] = useState(initialCode.toUpperCase());
  const [displayName, setDisplayName] = useState('');
  const [roomInfo, setRoomInfo] = useState<RoomCheckResult | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<TeamId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    const cleanCode = roomCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (cleanCode.length < 5 || cleanCode.length > 6) {
      setRoomInfo(null);
      setSelectedTeam(null);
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
          }
        } else {
          setRoomInfo(null);
          setSelectedTeam(null);
        }
      });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [roomCode]);

  const isTeamMode = roomInfo?.playMode === 'team';
  const teamMissing = Boolean(isTeamMode && !selectedTeam);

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
      }

      if (currentInfo.playMode === 'team' && !selectedTeam) {
        setErrorMsg('Pick a team first.');
        setJoining(false);
        return;
      }

      const existing = getPlayerSession(cleanCode);
      const data = await joinRoom(cleanCode, {
        name: cleanName.slice(0, 16),
        existingPlayerId:
          existing && existing.name.toLowerCase() === cleanName.toLowerCase()
            ? existing.playerId
            : undefined,
        team: currentInfo.playMode === 'team' ? (selectedTeam ?? undefined) : undefined,
      });
      savePlayerSession({ code: data.code, playerId: data.playerId, name: data.name });
      onNavigatePlay(data.code);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "That didn't go through. Check your connection and try again.",
      );
      setJoining(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg text-text flex flex-col">
      <header className="max-w-lg w-full mx-auto px-6 py-5">
        <button
          type="button"
          onClick={onBack}
          className="btn-ghost inline-flex items-center gap-1.5 text-sm px-2 py-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
      </header>

      <main className="flex-1 max-w-md w-full mx-auto px-6 pb-12 pt-4 flex flex-col">
        <div className="card p-5 sm:p-6 space-y-6">
          <div className="space-y-1.5">
            <h1 className="font-display font-semibold text-[28px] tracking-tight text-text leading-tight">
              Got a room code?
            </h1>
            <p className="text-sm text-muted">
              Enter the room code from the host&apos;s screen.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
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
                className="w-full h-12 rounded-[14px] border border-border focus:border-text focus:outline-none bg-surface px-4 font-mono font-bold text-lg tracking-[0.1em] uppercase text-text placeholder:text-faint tabular-nums"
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
                placeholder="e.g. Sam"
                className="w-full h-12 rounded-[14px] border border-border focus:border-text focus:outline-none bg-surface px-4 text-base text-text placeholder:text-faint"
              />
            </div>

            {isTeamMode && roomInfo && (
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
                        : 'bg-surface border-border text-text hover:border-text-faint'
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
                        : 'bg-surface border-border text-text hover:border-text-faint'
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
              className="btn-primary w-full h-[52px] text-base flex items-center justify-center gap-2 cursor-pointer mt-8"
            >
              {joining ? 'Setting things up…' : 'Let me in'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
