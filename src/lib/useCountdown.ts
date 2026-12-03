import { useEffect, useRef, useState } from 'react';

interface UseCountdownParams {
  questionStartedAt: number | null;
  timeLimitSec: number;
  serverNow: number;
  isPaused: boolean;
  pausedRemainingMs: number | null;
  active: boolean;
}

export function useCountdown({
  questionStartedAt,
  timeLimitSec,
  serverNow,
  isPaused,
  pausedRemainingMs,
  active,
}: UseCountdownParams) {
  const clockOffsetRef = useRef(serverNow - Date.now());
  useEffect(() => {
    clockOffsetRef.current = serverNow - Date.now();
  }, [serverNow]);

  const totalMs = Math.max(1000, timeLimitSec * 1000);

  const computeRemaining = () => {
    if (isPaused && pausedRemainingMs !== null) {
      return Math.max(0, pausedRemainingMs);
    }
    if (!active || !questionStartedAt) {
      return totalMs;
    }
    const serverCurrent = Date.now() + clockOffsetRef.current;
    const elapsed = serverCurrent - questionStartedAt;
    return Math.max(0, totalMs - elapsed);
  };

  const [remainingMs, setRemainingMs] = useState<number>(computeRemaining);

  useEffect(() => {
    setRemainingMs(computeRemaining());
    if (!active || isPaused || !questionStartedAt) return;

    const interval = window.setInterval(() => {
      const next = computeRemaining();
      setRemainingMs(next);
    }, 100);

    return () => window.clearInterval(interval);
  }, [questionStartedAt, timeLimitSec, isPaused, pausedRemainingMs, active, serverNow]);

  const remainingSec = Math.ceil(remainingMs / 1000);
  const progress = Math.max(0, Math.min(1, remainingMs / totalMs));
  const formatted = `00:${String(Math.max(0, remainingSec)).padStart(2, '0')}`;

  return { remainingMs, remainingSec, progress, formatted };
}

interface UseTargetCountdownParams {
  targetAt: number | null;
  totalDurationSec?: number | null;
  serverNow: number;
  active: boolean;
}

export function useTargetCountdown({
  targetAt,
  totalDurationSec,
  serverNow,
  active,
}: UseTargetCountdownParams) {
  const clockOffsetRef = useRef(serverNow - Date.now());
  useEffect(() => {
    clockOffsetRef.current = serverNow - Date.now();
  }, [serverNow]);

  const computeRemaining = () => {
    if (!active || !targetAt) return 0;
    const serverCurrent = Date.now() + clockOffsetRef.current;
    return Math.max(0, targetAt - serverCurrent);
  };

  const [remainingMs, setRemainingMs] = useState<number>(computeRemaining);

  useEffect(() => {
    setRemainingMs(computeRemaining());
    if (!active || !targetAt) return;

    const interval = window.setInterval(() => {
      setRemainingMs(computeRemaining());
    }, 200);

    return () => window.clearInterval(interval);
  }, [targetAt, serverNow, active]);

  const remainingSec = Math.ceil(remainingMs / 1000);
  const totalMs = Math.max(1000, (totalDurationSec ?? Math.max(1, remainingSec)) * 1000);
  const progress = targetAt && active ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;

  const mins = Math.floor(Math.max(0, remainingSec) / 60);
  const secs = Math.max(0, remainingSec) % 60;
  const formattedMMSS = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return { remainingMs, remainingSec, progress, formattedMMSS };
}
