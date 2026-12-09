import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { createRoom } from '../lib/api';
import {
  clearHostSession,
  getRecentHostSession,
  getRecentPlayerSession,
  getRecentSpectatorSession,
  saveHostSession,
} from '../lib/storage';

interface HomeViewProps {
  onNavigateHost: (hostToken: string) => void;
  onNavigateJoin: () => void;
  onNavigatePlay: (code: string) => void;
  onNavigateWatch: (code: string) => void;
}

export function HomeView({
  onNavigateHost,
  onNavigateJoin,
  onNavigatePlay,
  onNavigateWatch,
}: HomeViewProps) {
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [recentHost, setRecentHost] = useState(() => getRecentHostSession());
  const recentPlayer = getRecentPlayerSession();
  const recentSpectator = getRecentSpectatorSession();

  const handleHostCreate = async () => {
    setCreatingRoom(true);
    setNetworkError(null);
    try {
      const data = await createRoom();
      saveHostSession({ code: data.code, hostToken: data.hostToken });
      onNavigateHost(data.hostToken);
    } catch (err) {
      console.error('[noggin] handleHostCreate failed:', err);
      setNetworkError(
        err instanceof Error
          ? err.message
          : "Couldn't reach the game server. Reload the page and try again.",
      );
      setCreatingRoom(false);
    }
  };

  const handleDiscardRecentHost = () => {
    clearHostSession();
    setRecentHost(null);
  };

  return (
    <div className="min-h-screen bg-ambient text-text flex flex-col">
      <header className="max-w-4xl w-full mx-auto px-6 py-6 flex items-center justify-between gap-4">
        <a
          href="/"
          className="font-display font-bold text-xl tracking-tight text-text whitespace-nowrap shrink-0"
        >
          noggin<span className="text-accent">.</span>
        </a>
        <nav className="flex items-center gap-6 text-sm font-medium text-muted">
          <button
            type="button"
            onClick={onNavigateJoin}
            className="hover:text-text transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Join a round
          </button>
          <a
            href="#how-it-works"
            className="hidden sm:inline hover:text-text transition-colors whitespace-nowrap shrink-0"
          >
            How it works
          </a>
        </nav>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 pt-6 pb-12 sm:pt-12 sm:pb-16 space-y-14">
        <div className="max-w-2xl space-y-8">
          {recentHost && (
            <div className="rounded-2xl border border-border bg-surface px-5 py-3 flex flex-wrap items-center justify-between gap-3 min-w-0">
              <p className="text-sm text-muted min-w-0 break-words">
                Round in progress{' '}
                <span className="font-mono font-semibold text-text tabular-nums">
                  ({recentHost.code})
                </span>
              </p>
              <div className="flex items-center gap-4 shrink-0 text-sm font-medium">
                <button
                  type="button"
                  onClick={() => onNavigateHost(recentHost.hostToken)}
                  className="text-accent hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
                >
                  Resume
                </button>
                <button
                  type="button"
                  onClick={handleDiscardRecentHost}
                  className="text-muted hover:text-text cursor-pointer whitespace-nowrap"
                >
                  Discard
                </button>
              </div>
            </div>
          )}

          <div className="space-y-3">
            <h1 className="font-display font-semibold text-[32px] sm:text-[44px] tracking-tight text-text leading-[1.08] text-balance">
              Finally, a game that counts.
            </h1>
            <p className="text-base text-muted max-w-xl leading-relaxed">
              No sign-ups. No apps. Just your people and a score nobody lets you forget.
            </p>
          </div>

          {networkError && (
            <div className="flex flex-wrap items-center gap-3" role="alert">
              <p className="text-sm font-medium text-danger">{networkError}</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="btn-secondary px-4 h-10 text-sm cursor-pointer"
              >
                Refresh page
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <button
              type="button"
              onClick={handleHostCreate}
              disabled={creatingRoom}
              className="btn-primary p-5 text-left cursor-pointer flex flex-col justify-between gap-7 min-h-[116px]"
            >
              <div className="flex items-center justify-between w-full">
                <span className="font-display font-semibold text-base">
                  {creatingRoom ? 'Setting things up…' : 'Host a round'}
                </span>
                <ArrowRight className="w-4 h-4 opacity-90 shrink-0" />
              </div>
              <p className="text-sm opacity-90">You pick the questions. You run it.</p>
            </button>

            <button
              type="button"
              onClick={onNavigateJoin}
              className="btn-secondary bg-surface p-5 text-left cursor-pointer flex flex-col justify-between gap-7 min-h-[116px]"
            >
              <div className="flex items-center justify-between w-full">
                <span className="font-display font-semibold text-base text-text">Join a round</span>
                <ArrowRight className="w-4 h-4 text-muted shrink-0" />
              </div>
              <p className="text-sm text-muted">Got a room code? Jump in.</p>
            </button>
          </div>

          {(recentPlayer || recentSpectator) && (
            <div className="flex flex-wrap items-center gap-4 min-w-0">
              {recentPlayer && (
                <button
                  type="button"
                  onClick={() => onNavigatePlay(recentPlayer.code)}
                  className="btn-ghost inline-flex items-center gap-1.5 text-sm text-accent hover:underline underline-offset-4 cursor-pointer max-w-full"
                >
                  <span className="truncate">
                    Rejoin {recentPlayer.code} as {recentPlayer.name}
                  </span>
                </button>
              )}
              {recentSpectator && recentSpectator.code !== recentPlayer?.code && (
                <button
                  type="button"
                  onClick={() => onNavigateWatch(recentSpectator.code)}
                  className="btn-ghost inline-flex items-center gap-1.5 text-sm text-muted hover:text-text hover:underline underline-offset-4 cursor-pointer max-w-full"
                >
                  <span className="truncate">
                    Keep watching {recentSpectator.code}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>

        <section id="how-it-works" className="pt-8 border-t border-border space-y-5">
          <h2 className="field-label">How it works</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="space-y-1.5">
              <span className="font-mono text-[13px] font-semibold text-accent tabular-nums">
                01
              </span>
              <p className="font-display font-semibold text-base text-text">Pick your questions</p>
              <p className="text-sm text-muted leading-relaxed">
                Write your own, load a pack, or paste a list. 10 to 50 questions per round.
              </p>
            </div>
            <div className="space-y-1.5">
              <span className="font-mono text-[13px] font-semibold text-[var(--opt-b)] tabular-nums">
                02
              </span>
              <p className="font-display font-semibold text-base text-text">Share the room code</p>
              <p className="text-sm text-muted leading-relaxed">
                Everyone hops in from their phone browser in seconds.
              </p>
            </div>
            <div className="space-y-1.5">
              <span className="font-mono text-[13px] font-semibold text-[var(--opt-c)] tabular-nums">
                03
              </span>
              <p className="font-display font-semibold text-base text-text">Play. Argue. Repeat.</p>
              <p className="text-sm text-muted leading-relaxed">
                Fast answers score higher. Bragging rights carry on.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="max-w-4xl w-full mx-auto px-6 py-6 text-sm text-faint">
        Built with ❤️ for REM house
      </footer>
    </div>
  );
}
