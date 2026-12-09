import { useCallback, useEffect, useState } from 'react';
import type { CheerEvent, TeamId } from '../shared/types';

export interface ActiveCheerBurst {
  count: number;
  lastSpectator: string;
  lastCheerAt: number;
  expiresAt: number;
}

const BADGE_TTL_MS = 2600;
const TICKER_TTL_MS = 4500;

export function useCheerFeed() {
  const [activeCheers, setActiveCheers] = useState<Record<string, ActiveCheerBurst>>({});
  const [activeTeamCheers, setActiveTeamCheers] = useState<
    Partial<Record<TeamId, ActiveCheerBurst>>
  >({});
  const [recentCheers, setRecentCheers] = useState<CheerEvent[]>([]);

  const pushCheer = useCallback((event: CheerEvent) => {
    const now = Date.now();
    setActiveCheers((prev) => {
      const existing = prev[event.playerId];
      const nextCount =
        existing && existing.expiresAt > now ? existing.count + 1 : 1;
      return {
        ...prev,
        [event.playerId]: {
          count: nextCount,
          lastSpectator: event.spectatorName,
          lastCheerAt: now,
          expiresAt: now + BADGE_TTL_MS,
        },
      };
    });

    if (event.playerTeam === 'A' || event.playerTeam === 'B') {
      const team = event.playerTeam;
      setActiveTeamCheers((prev) => {
        const existing = prev[team];
        const nextCount =
          existing && existing.expiresAt > now ? existing.count + 1 : 1;
        return {
          ...prev,
          [team]: {
            count: nextCount,
            lastSpectator: event.spectatorName,
            lastCheerAt: now,
            expiresAt: now + BADGE_TTL_MS,
          },
        };
      });
    }

    setRecentCheers((prev) => [{ ...event, createdAt: now }, ...prev].slice(0, 6));
  }, []);

  const hasItems =
    Object.keys(activeCheers).length > 0 ||
    Object.keys(activeTeamCheers).length > 0 ||
    recentCheers.length > 0;

  useEffect(() => {
    if (!hasItems) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setActiveCheers((prev) => {
        let changed = false;
        const next: Record<string, ActiveCheerBurst> = {};
        for (const [playerId, burst] of Object.entries(prev)) {
          if (burst.expiresAt > now) {
            next[playerId] = burst;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });

      setActiveTeamCheers((prev) => {
        let changed = false;
        const next: Partial<Record<TeamId, ActiveCheerBurst>> = {};
        for (const key of ['A', 'B'] as const) {
          const burst = prev[key];
          if (burst && burst.expiresAt > now) {
            next[key] = burst;
          } else if (burst) {
            changed = true;
          }
        }
        return changed ? next : prev;
      });

      setRecentCheers((prev) => {
        const filtered = prev.filter((item) => now - item.createdAt < TICKER_TTL_MS);
        return filtered.length === prev.length ? prev : filtered;
      });
    }, 350);

    return () => window.clearInterval(timer);
  }, [hasItems]);

  return { activeCheers, activeTeamCheers, recentCheers, pushCheer };
}
