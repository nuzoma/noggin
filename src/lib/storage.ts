export interface PlayerSession {
  code: string;
  playerId: string;
  name: string;
}

export interface SpectatorSession {
  code: string;
  spectatorId: string;
  name: string;
}

export interface HostSession {
  code: string;
  hostToken: string;
}

const PLAYER_KEY_PREFIX = 'housequiz_player_';
const SPECTATOR_KEY_PREFIX = 'housequiz_spectator_';
const RECENT_PLAYER_KEY = 'housequiz_recent_player';
const RECENT_SPECTATOR_KEY = 'housequiz_recent_spectator';
const RECENT_HOST_KEY = 'housequiz_recent_host';

export function savePlayerSession(session: PlayerSession) {
  try {
    const code = session.code.toUpperCase();
    localStorage.setItem(`${PLAYER_KEY_PREFIX}${code}`, JSON.stringify({ ...session, code }));
    localStorage.setItem(RECENT_PLAYER_KEY, JSON.stringify({ ...session, code }));
  } catch {
    // Ignore storage quota errors
  }
}

export function getPlayerSession(code: string): PlayerSession | null {
  try {
    const raw = localStorage.getItem(`${PLAYER_KEY_PREFIX}${code.toUpperCase()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlayerSession;
    if (!parsed?.playerId || !parsed?.code) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearPlayerSession(code: string) {
  try {
    localStorage.removeItem(`${PLAYER_KEY_PREFIX}${code.toUpperCase()}`);
    const recent = getRecentPlayerSession();
    if (recent && recent.code.toUpperCase() === code.toUpperCase()) {
      localStorage.removeItem(RECENT_PLAYER_KEY);
    }
  } catch {
    // Ignore
  }
}

export function getRecentPlayerSession(): PlayerSession | null {
  try {
    const raw = localStorage.getItem(RECENT_PLAYER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlayerSession;
    return parsed?.playerId && parsed?.code ? parsed : null;
  } catch {
    return null;
  }
}

export function saveSpectatorSession(session: SpectatorSession) {
  try {
    const code = session.code.toUpperCase();
    localStorage.setItem(`${SPECTATOR_KEY_PREFIX}${code}`, JSON.stringify({ ...session, code }));
    localStorage.setItem(RECENT_SPECTATOR_KEY, JSON.stringify({ ...session, code }));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSpectatorSession(code: string): SpectatorSession | null {
  try {
    const raw = localStorage.getItem(`${SPECTATOR_KEY_PREFIX}${code.toUpperCase()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SpectatorSession;
    if (!parsed?.spectatorId || !parsed?.code) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearSpectatorSession(code: string) {
  try {
    localStorage.removeItem(`${SPECTATOR_KEY_PREFIX}${code.toUpperCase()}`);
    const recent = getRecentSpectatorSession();
    if (recent && recent.code.toUpperCase() === code.toUpperCase()) {
      localStorage.removeItem(RECENT_SPECTATOR_KEY);
    }
  } catch {
    // Ignore
  }
}

export function getRecentSpectatorSession(): SpectatorSession | null {
  try {
    const raw = localStorage.getItem(RECENT_SPECTATOR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SpectatorSession;
    return parsed?.spectatorId && parsed?.code ? parsed : null;
  } catch {
    return null;
  }
}

export function saveHostSession(session: HostSession) {
  try {
    localStorage.setItem(RECENT_HOST_KEY, JSON.stringify(session));
  } catch {
    // Ignore
  }
}

export function getRecentHostSession(): HostSession | null {
  try {
    const raw = localStorage.getItem(RECENT_HOST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HostSession;
    return parsed?.hostToken && parsed?.code ? parsed : null;
  } catch {
    return null;
  }
}

export function clearHostSession() {
  try {
    localStorage.removeItem(RECENT_HOST_KEY);
  } catch {
    // Ignore
  }
}
