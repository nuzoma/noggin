import type { HostRoomView, ParticipantRole, QuestionInput, WSServerMessage } from '../shared/types';

export type ApiErrorKind = 'auth' | 'http' | 'network' | 'validation';

export interface GameUnderwayInfo {
  code: string;
  roomTitle: string;
  roomStatus: string;
  currentQuestionNumber: number;
  totalQuestions: number;
  playersCount: number;
  lobbyEntryLocked?: boolean;
}

export class ApiRequestError extends Error {
  public readonly kind: ApiErrorKind;
  public readonly status?: number;
  public readonly gameUnderway?: GameUnderwayInfo;

  constructor(
    kind: ApiErrorKind,
    message: string,
    status?: number,
    gameUnderway?: GameUnderwayInfo,
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.kind = kind;
    this.status = status;
    this.gameUnderway = gameUnderway;
  }
}

const AUTH_REFRESH_MSG =
  'Your preview session needs a quick refresh — reload the page and try again.';
const CONNECTION_MSG = "That didn't go through. Check your connection and try again.";
const WARMUP_MSG = 'Server is waking up — try again in a second.';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function isRetriableError(err: unknown): boolean {
  if (err instanceof ApiRequestError) {
    if (err.kind === 'network') return true;
    if (err.kind === 'http') {
      return (
        err.status === undefined ||
        err.status === 200 ||
        err.status === 408 ||
        err.status === 429 ||
        err.status >= 500
      );
    }
    return false;
  }
  return true;
}

async function parseApiJson<T>(res: Response): Promise<T> {
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
    throw new ApiRequestError('auth', AUTH_REFRESH_MSG, res.status || 302);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (res.status >= 500 || res.status === 200) {
      throw new ApiRequestError('http', WARMUP_MSG, res.status);
    }
    throw new ApiRequestError('http', CONNECTION_MSG, res.status);
  }

  let data: T;
  try {
    data = (await res.json()) as T;
  } catch {
    throw new ApiRequestError('http', CONNECTION_MSG, res.status);
  }

  return data;
}

function createRoomViaWebSocket(timeoutMs = 4500): Promise<{ code: string; hostToken: string }> {
  return new Promise((resolve, reject) => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;
    let settled = false;
    let ws: WebSocket;

    try {
      ws = new WebSocket(url);
    } catch {
      reject(new ApiRequestError('network', CONNECTION_MSG));
      return;
    }

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {
        // Ignore close error
      }
      reject(new ApiRequestError('network', CONNECTION_MSG));
    }, timeoutMs);

    ws.onopen = () => {
      try {
        ws.send(JSON.stringify({ type: 'host:create_room' }));
      } catch {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          reject(new ApiRequestError('network', CONNECTION_MSG));
        }
      }
    };

    ws.onmessage = (event) => {
      if (settled) return;
      try {
        const msg = JSON.parse(event.data as string) as WSServerMessage;
        if (msg.type === 'host:created' && msg.payload?.code && msg.payload?.hostToken) {
          settled = true;
          window.clearTimeout(timer);
          ws.close();
          resolve(msg.payload);
        }
      } catch {
        // Ignore invalid messages
      }
    };

    ws.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(new ApiRequestError('network', CONNECTION_MSG));
    };

    ws.onclose = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      reject(new ApiRequestError('network', CONNECTION_MSG));
    };
  });
}

export async function createRoom(): Promise<{ code: string; hostToken: string }> {
  let lastError: ApiRequestError | null = null;

  const tryHttp = async (url: string, init: RequestInit): Promise<{ code: string; hostToken: string }> => {
    const res = await fetch(url, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'manual',
    });
    const data = await parseApiJson<{ code?: string; hostToken?: string; error?: string }>(res);
    if (!res.ok || !data.code || !data.hostToken) {
      throw new ApiRequestError('http', data.error || `HTTP ${res.status}`, res.status);
    }
    return { code: data.code, hostToken: data.hostToken };
  };

  // Transport 1: POST /api/rooms
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await tryHttp('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
    } catch (err) {
      const apiErr =
        err instanceof ApiRequestError
          ? err
          : new ApiRequestError(
              'network',
              err instanceof Error && err.message ? err.message : 'Network error',
            );
      lastError = apiErr;
      if (apiErr.kind === 'auth' || !isRetriableError(apiErr) || attempt === 1) break;
      await delay(300);
    }
  }

  // Transport 2: GET /api/rooms/create (if not an auth redirect)
  if (lastError?.kind !== 'auth') {
    try {
      return await tryHttp(`/api/rooms/create?t=${Date.now()}`, {
        method: 'GET',
      });
    } catch (err) {
      const apiErr =
        err instanceof ApiRequestError
          ? err
          : new ApiRequestError(
              'network',
              err instanceof Error && err.message ? err.message : 'Network error',
            );
      lastError = apiErr;
    }
  }

  // Transport 3: GET /_game/rooms/create (in case /api/* is intercepted)
  if (lastError?.kind !== 'auth') {
    try {
      return await tryHttp(`/_game/rooms/create?t=${Date.now()}`, {
        method: 'GET',
      });
    } catch (err) {
      const apiErr =
        err instanceof ApiRequestError
          ? err
          : new ApiRequestError(
              'network',
              err instanceof Error && err.message ? err.message : 'Network error',
            );
      lastError = apiErr;
    }
  }

  // Transport 4: WebSocket fallback
  if (lastError?.kind !== 'auth') {
    try {
      return await createRoomViaWebSocket();
    } catch {
      // Fall through to report diagnostic error
    }
  }

  if (lastError?.kind === 'auth') {
    throw lastError;
  }

  const hostHint = typeof window !== 'undefined' ? window.location.host : '';
  if (lastError?.status === 404) {
    throw new ApiRequestError(
      'http',
      `No game server is running on ${hostHint} (HTTP 404). Open the app from its full-stack URL (such as the AI Studio preview/shared link) rather than static-only hosting.`,
      404,
    );
  }

  const reason = lastError?.status
    ? `HTTP ${lastError.status} on ${hostHint}`
    : lastError?.message && lastError.message !== CONNECTION_MSG
      ? `${lastError.message} on ${hostHint}`
      : `network blocked on ${hostHint}`;
  throw new ApiRequestError(
    lastError?.kind ?? 'network',
    `Couldn't reach the game server (${reason}). Reload the page and try again.`,
    lastError?.status,
  );
}

export interface RoomCheckResult {
  code: string;
  title: string;
  status: string;
  playersCount: number;
  spectatorCount: number;
  totalQuestions: number;
  currentQuestionNumber: number;
  playMode: 'individual' | 'team';
  teamAName: string | null;
  teamBName: string | null;
  lobbyClosesAt: number | null;
  lobbyTimerDurationSec: number | null;
  lobbyEntryLocked: boolean;
  serverNow: number;
  canJoin: boolean;
  canWatch: boolean;
}

export async function checkRoom(
  code: string,
): Promise<{ ok: true; room: RoomCheckResult } | { ok: false; error?: string }> {
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/check`, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'manual',
    });
    if (res.status === 404) {
      return { ok: false, error: "That code didn't work. Double-check with the host — codes are 5–6 letters." };
    }
    const data = await parseApiJson<{
      ok: boolean;
      code?: string;
      title?: string;
      status?: string;
      playersCount?: number;
      spectatorCount?: number;
      totalQuestions?: number;
      currentQuestionNumber?: number;
      playMode?: 'individual' | 'team';
      teamAName?: string | null;
      teamBName?: string | null;
      lobbyClosesAt?: number | null;
      lobbyTimerDurationSec?: number | null;
      lobbyEntryLocked?: boolean;
      serverNow?: number;
      canJoin?: boolean;
      canWatch?: boolean;
      error?: string;
    }>(res);
    if (res.ok && data.ok && data.code) {
      const status = data.status ?? 'lobby';
      const lobbyEntryLocked = Boolean(data.lobbyEntryLocked);
      return {
        ok: true,
        room: {
          code: data.code,
          title: data.title ?? 'Trivia round',
          status,
          playersCount: data.playersCount ?? 0,
          spectatorCount: data.spectatorCount ?? 0,
          totalQuestions: data.totalQuestions ?? 0,
          currentQuestionNumber: data.currentQuestionNumber ?? 1,
          playMode: data.playMode === 'team' ? 'team' : 'individual',
          teamAName: data.teamAName ?? null,
          teamBName: data.teamBName ?? null,
          lobbyClosesAt: data.lobbyClosesAt ?? null,
          lobbyTimerDurationSec: data.lobbyTimerDurationSec ?? null,
          lobbyEntryLocked,
          serverNow: data.serverNow ?? Date.now(),
          canJoin:
            typeof data.canJoin === 'boolean'
              ? data.canJoin
              : (status === 'setup' || status === 'lobby') && !lobbyEntryLocked,
          canWatch: typeof data.canWatch === 'boolean' ? data.canWatch : true,
        },
      };
    }
    return { ok: false, error: data.error };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : CONNECTION_MSG,
    };
  }
}

export interface JoinRoomResult {
  role: ParticipantRole;
  code: string;
  playerId?: string;
  spectatorId?: string;
  name: string;
  team: 'A' | 'B' | null;
  backingPlayerId?: string | null;
}

export async function joinRoom(
  code: string,
  payload: {
    name: string;
    role?: ParticipantRole;
    existingPlayerId?: string;
    existingSpectatorId?: string;
    team?: 'A' | 'B';
  },
): Promise<JoinRoomResult> {
  let lastError: ApiRequestError | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'manual',
      });

      const data = await parseApiJson<{
        ok: boolean;
        role?: ParticipantRole;
        code?: string;
        playerId?: string;
        spectatorId?: string;
        name?: string;
        team?: 'A' | 'B' | null;
        backingPlayerId?: string | null;
        error?: string;
        gameStarted?: boolean;
        roomTitle?: string;
        roomStatus?: string;
        currentQuestionNumber?: number;
        totalQuestions?: number;
        playersCount?: number;
      }>(res);

      const resolvedRole: ParticipantRole =
        data.role === 'spectator' || payload.role === 'spectator' ? 'spectator' : 'player';
      const hasIdentity =
        resolvedRole === 'spectator' ? Boolean(data.spectatorId) : Boolean(data.playerId);

      if (!res.ok || !data.ok || !data.code || !hasIdentity || !data.name) {
        const isClientRejection = res.status >= 400 && res.status < 500;
        const gameUnderway: GameUnderwayInfo | undefined =
          res.status === 409 || data.gameStarted
            ? {
                code: code.toUpperCase(),
                roomTitle: data.roomTitle || 'Live round',
                roomStatus: data.roomStatus || 'question',
                currentQuestionNumber: data.currentQuestionNumber ?? 1,
                totalQuestions: data.totalQuestions ?? 0,
                playersCount: data.playersCount ?? 0,
                lobbyEntryLocked: data.roomStatus === 'lobby',
              }
            : undefined;
        throw new ApiRequestError(
          isClientRejection ? 'validation' : 'http',
          data.error ||
            "That code didn't work. Double-check with the host — codes are 5–6 letters.",
          res.status,
          gameUnderway,
        );
      }

      return {
        role: resolvedRole,
        code: data.code,
        playerId: data.playerId,
        spectatorId: data.spectatorId,
        name: data.name,
        team: data.team === 'A' || data.team === 'B' ? data.team : null,
        backingPlayerId: data.backingPlayerId ?? null,
      };
    } catch (err) {
      const apiErr =
        err instanceof ApiRequestError
          ? err
          : new ApiRequestError('network', CONNECTION_MSG);
      lastError = apiErr;
      if (!isRetriableError(apiErr) || attempt === 1) break;
      await delay(350);
    }
  }

  throw lastError ?? new ApiRequestError('network', CONNECTION_MSG);
}

export async function generateQuestions(params: {
  topic: string;
  count: number;
  vibe?: string;
}): Promise<QuestionInput[]> {
  let res: Response;
  try {
    res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'manual',
    });
  } catch {
    throw new ApiRequestError('network', CONNECTION_MSG);
  }

  const data = await parseApiJson<{
    ok: boolean;
    questions?: QuestionInput[];
    error?: string;
  }>(res);

  if (!res.ok || !data.ok || !Array.isArray(data.questions)) {
    throw new ApiRequestError(
      res.status >= 400 && res.status < 500 ? 'validation' : 'http',
      data.error || 'Could not generate questions right now. Try again.',
      res.status,
    );
  }

  return data.questions;
}

export async function fetchHostRoom(
  hostToken: string,
): Promise<{ ok: true; room: HostRoomView } | { ok: false; notFound: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/host/${encodeURIComponent(hostToken)}`, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'manual',
    });
    if (res.status === 404) {
      return { ok: false, notFound: true, error: 'Host room not found or expired.' };
    }
    const data = await parseApiJson<{ ok: boolean; room?: HostRoomView; error?: string }>(res);
    if (res.ok && data.ok && data.room) {
      return { ok: true, room: data.room };
    }
    return { ok: false, notFound: false, error: data.error };
  } catch (err) {
    return {
      ok: false,
      notFound: false,
      error: err instanceof Error ? err.message : CONNECTION_MSG,
    };
  }
}
