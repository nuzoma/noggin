import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { WebSocket } from 'ws';
import type {
  CheerEvent,
  HostRoomView,
  LeaderboardEntry,
  PlayMode,
  PlayerPublic,
  PlayerRoomView,
  PlayerRoundSummary,
  Question,
  QuestionInput,
  QuestionOutcome,
  QuestionScoring,
  RoomStatus,
  SpectatorPublic,
  SpectatorRoomView,
  TeamId,
  TeamScoreEntry,
  TeamVoteSummary,
} from '../src/shared/types';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;
const ROOM_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours inactivity
const MAX_QUESTIONS = 50;
const MIN_QUESTIONS = 10;
const SNAPSHOT_PATH = path.join('/tmp', 'housequiz-rooms-v1.json');

interface AnswerEntry {
  playerId: string;
  questionIndex: number;
  choiceIndex: number;
  answeredAt: number;
  isCorrect: boolean;
  points: number;
  speedBonus: number;
}

interface InternalPlayer {
  id: string;
  name: string;
  score: number;
  lastSeen: number;
  lastPoints: number;
  lastCorrect: boolean | null;
  team: TeamId | null;
  readyForRound: boolean;
  votedForPlayerId: string | null;
  lastCheerAt: number;
}

interface InternalSpectator {
  id: string;
  name: string;
  team: TeamId | null;
  backingPlayerId: string | null;
  lastSeen: number;
  lastCheerAt: number;
}

interface InternalRoom {
  id: string;
  code: string;
  hostToken: string;
  title: string;
  roundNumber: number;
  status: RoomStatus;
  playMode: PlayMode;
  teamAName: string | null;
  teamBName: string | null;
  teamRepIds: { A: string | null; B: string | null };
  lobbyClosesAt: number | null;
  lobbyTimerDurationSec: number | null;
  lobbyEntryLocked: boolean;
  questions: Question[];
  currentQuestionIndex: number;
  questionStartedAt: number | null;
  isPaused: boolean;
  pausedRemainingMs: number | null;
  players: Map<string, InternalPlayer>;
  spectators: Map<string, InternalSpectator>;
  answers: AnswerEntry[];
  revealedWinningIndices: Record<number, number[]>;
  createdAt: number;
  updatedAt: number;
}

interface SerializedRoom {
  id: string;
  code: string;
  hostToken: string;
  title?: string;
  roundNumber?: number;
  status: RoomStatus;
  playMode?: PlayMode;
  teamAName?: string | null;
  teamBName?: string | null;
  teamRepIds?: { A: string | null; B: string | null };
  lobbyClosesAt?: number | null;
  lobbyTimerDurationSec?: number | null;
  lobbyEntryLocked?: boolean;
  questions: Array<Question & { scoring?: QuestionScoring }>;
  currentQuestionIndex: number;
  questionStartedAt: number | null;
  isPaused: boolean;
  pausedRemainingMs: number | null;
  players: Array<
    Omit<InternalPlayer, 'lastCheerAt'> & {
      team?: TeamId | null;
      readyForRound?: boolean;
      votedForPlayerId?: string | null;
    }
  >;
  spectators?: Array<{
    id: string;
    name: string;
    team?: TeamId | null;
    backingPlayerId: string | null;
    lastSeen: number;
  }>;
  answers: AnswerEntry[];
  revealedWinningIndices?: Record<number, number[]>;
  createdAt: number;
  updatedAt: number;
}

function generateRoomCode(existingCodes: Set<string>): string {
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) {
      const idx = crypto.randomInt(0, CODE_ALPHABET.length);
      code += CODE_ALPHABET[idx];
    }
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  throw new Error('Could not allocate unique room code');
}

function sanitizeQuestions(inputs: QuestionInput[]): Question[] {
  const valid: Question[] = [];
  for (const item of inputs.slice(0, MAX_QUESTIONS)) {
    const prompt = typeof item.prompt === 'string' ? item.prompt.trim() : '';
    const options = Array.isArray(item.options)
      ? item.options.map((o) => String(o ?? '').trim()).filter((o) => o.length > 0).slice(0, 4)
      : [];
    if (!prompt || options.length < 2) continue;
    const correctIndex =
      Number.isInteger(item.correctIndex) && item.correctIndex >= 0 && item.correctIndex < options.length
        ? item.correctIndex
        : 0;
    const rawTime = Number(item.timeLimitSec);
    const timeLimitSec = Number.isFinite(rawTime)
      ? Math.max(5, Math.min(120, Math.round(rawTime)))
      : 20;
    const scoring: QuestionScoring = item.scoring === 'majority' ? 'majority' : 'correct';
    valid.push({
      id: crypto.randomUUID(),
      prompt,
      options,
      correctIndex,
      timeLimitSec,
      scoring,
    });
  }
  return valid;
}

function sanitizeDisplayName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Player';
  return cleaned.slice(0, 16);
}

function sanitizeTeamName(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 16);
  return cleaned || null;
}

function dedupeName(desired: string, existingNames: Set<string>): string {
  const lowerExisting = new Set(Array.from(existingNames).map((n) => n.toLowerCase()));
  if (!lowerExisting.has(desired.toLowerCase())) {
    return desired;
  }
  let counter = 2;
  while (counter < 100) {
    const suffix = ` (${counter})`;
    const maxBase = Math.max(1, 16 - suffix.length);
    const candidate = `${desired.slice(0, maxBase).trimEnd()}${suffix}`;
    if (!lowerExisting.has(candidate.toLowerCase())) {
      return candidate;
    }
    counter++;
  }
  return `Player ${crypto.randomInt(100, 999)}`;
}

export class RoomManager {
  private roomsByCode = new Map<string, InternalRoom>();
  private roomsByHostToken = new Map<string, InternalRoom>();
  private lobbyTimers = new Map<string, NodeJS.Timeout>();
  private questionTimers = new Map<string, NodeJS.Timeout>();
  private hostSockets = new Map<string, Set<WebSocket>>();
  private playerSockets = new Map<string, Map<string, Set<WebSocket>>>(); // code -> playerId -> sockets
  private spectatorSockets = new Map<string, Map<string, Set<WebSocket>>>(); // code -> spectatorId -> sockets
  private saveTimeout: NodeJS.Timeout | null = null;

  constructor() {
    this.loadSnapshot();
    setInterval(() => this.sweepExpiredRooms(), 60 * 1000).unref();
  }

  private scheduleSave() {
    if (this.saveTimeout) return;
    this.saveTimeout = setTimeout(() => {
      this.saveTimeout = null;
      this.writeSnapshot();
    }, 400);
  }

  private writeSnapshot() {
    try {
      const data: SerializedRoom[] = [];
      for (const room of this.roomsByCode.values()) {
        data.push({
          id: room.id,
          code: room.code,
          hostToken: room.hostToken,
          title: room.title,
          roundNumber: room.roundNumber,
          status: room.status,
          playMode: room.playMode,
          teamAName: room.teamAName,
          teamBName: room.teamBName,
          teamRepIds: room.teamRepIds,
          lobbyClosesAt: room.lobbyClosesAt,
          lobbyTimerDurationSec: room.lobbyTimerDurationSec,
          lobbyEntryLocked: room.lobbyEntryLocked,
          questions: room.questions,
          currentQuestionIndex: room.currentQuestionIndex,
          questionStartedAt: room.questionStartedAt,
          isPaused: room.isPaused,
          pausedRemainingMs: room.pausedRemainingMs,
          players: Array.from(room.players.values()).map((p) => ({
            id: p.id,
            name: p.name,
            score: p.score,
            lastSeen: p.lastSeen,
            lastPoints: p.lastPoints,
            lastCorrect: p.lastCorrect,
            team: p.team,
            readyForRound: p.readyForRound,
            votedForPlayerId: p.votedForPlayerId,
          })),
          spectators: Array.from(room.spectators.values()).map((s) => ({
            id: s.id,
            name: s.name,
            team: s.team,
            backingPlayerId: s.backingPlayerId,
            lastSeen: s.lastSeen,
          })),
          answers: room.answers,
          revealedWinningIndices: room.revealedWinningIndices,
          createdAt: room.createdAt,
          updatedAt: room.updatedAt,
        });
      }
      fs.writeFileSync(SNAPSHOT_PATH, JSON.stringify(data), 'utf8');
    } catch {
      // Ignore transient disk write errors
    }
  }

  private loadSnapshot() {
    try {
      if (!fs.existsSync(SNAPSHOT_PATH)) return;
      const raw = fs.readFileSync(SNAPSHOT_PATH, 'utf8');
      const list = JSON.parse(raw) as SerializedRoom[];
      if (!Array.isArray(list)) return;
      const now = Date.now();
      for (const item of list) {
        if (now - item.updatedAt > ROOM_TTL_MS) continue;
        const room: InternalRoom = {
          id: item.id,
          code: item.code,
          hostToken: item.hostToken,
          title: item.title || 'Untitled round',
          roundNumber: item.roundNumber || 1,
          status: item.status,
          playMode: item.playMode === 'team' ? 'team' : 'individual',
          teamAName: item.teamAName ?? null,
          teamBName: item.teamBName ?? null,
          teamRepIds: {
            A: item.teamRepIds?.A ?? null,
            B: item.teamRepIds?.B ?? null,
          },
          lobbyClosesAt: item.lobbyClosesAt ?? null,
          lobbyTimerDurationSec: item.lobbyTimerDurationSec ?? null,
          lobbyEntryLocked: false,
          questions: (item.questions ?? []).map((q) => ({
            ...q,
            scoring: q.scoring === 'majority' ? 'majority' : 'correct',
          })),
          currentQuestionIndex: item.currentQuestionIndex,
          questionStartedAt: item.questionStartedAt,
          isPaused: item.status === 'question' ? true : item.isPaused,
          pausedRemainingMs:
            item.status === 'question' && !item.isPaused && item.questionStartedAt
              ? Math.max(
                  1000,
                  (item.questions[item.currentQuestionIndex]?.timeLimitSec ?? 20) * 1000 -
                    (now - item.questionStartedAt),
                )
              : item.pausedRemainingMs,
          players: new Map(
            (item.players ?? []).map((p) => [
              p.id,
              {
                ...p,
                team: p.team === 'A' || p.team === 'B' ? p.team : null,
                readyForRound: p.readyForRound !== false,
                votedForPlayerId: p.votedForPlayerId ?? null,
                lastCheerAt: 0,
              },
            ]),
          ),
          spectators: new Map(
            (item.spectators ?? []).map((s) => [
              s.id,
              {
                id: s.id,
                name: s.name,
                team: s.team === 'A' || s.team === 'B' ? s.team : null,
                backingPlayerId: s.backingPlayerId ?? null,
                lastSeen: s.lastSeen ?? now,
                lastCheerAt: 0,
              },
            ]),
          ),
          answers: item.answers ?? [],
          revealedWinningIndices: item.revealedWinningIndices ?? {},
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
        };
        this.roomsByCode.set(room.code, room);
        this.roomsByHostToken.set(room.hostToken, room);

        if (room.status === 'lobby' && room.lobbyClosesAt) {
          const remaining = room.lobbyClosesAt - now;
          if (remaining > 200) {
            this.scheduleLobbyTimeout(room, remaining);
          } else {
            this.handleLobbyTimerExpired(room);
          }
        }
      }
    } catch {
      // Start fresh if snapshot unreadable
    }
  }

  private sweepExpiredRooms() {
    const now = Date.now();
    for (const room of Array.from(this.roomsByCode.values())) {
      if (now - room.updatedAt > ROOM_TTL_MS) {
        this.destroyRoom(room, 'Room expired after 4 hours of inactivity.');
      }
    }
  }

  private destroyRoom(room: InternalRoom, reason: string) {
    this.clearLobbyTimer(room.code);
    this.clearQuestionTimer(room.code);
    this.roomsByCode.delete(room.code);
    this.roomsByHostToken.delete(room.hostToken);

    const payload = JSON.stringify({ type: 'room:closed', message: reason });
    const hSockets = this.hostSockets.get(room.code);
    if (hSockets) {
      for (const ws of hSockets) {
        if (ws.readyState === 1) ws.send(payload);
      }
      this.hostSockets.delete(room.code);
    }

    const pMap = this.playerSockets.get(room.code);
    if (pMap) {
      for (const sockets of pMap.values()) {
        for (const ws of sockets) {
          if (ws.readyState === 1) ws.send(payload);
        }
      }
      this.playerSockets.delete(room.code);
    }

    const spMap = this.spectatorSockets.get(room.code);
    if (spMap) {
      for (const sockets of spMap.values()) {
        for (const ws of sockets) {
          if (ws.readyState === 1) ws.send(payload);
        }
      }
      this.spectatorSockets.delete(room.code);
    }
    this.scheduleSave();
  }

  private touch(room: InternalRoom) {
    room.updatedAt = Date.now();
    this.scheduleSave();
  }

  private clearLobbyTimer(code: string) {
    const existing = this.lobbyTimers.get(code);
    if (existing) {
      clearTimeout(existing);
      this.lobbyTimers.delete(code);
    }
  }

  private clearQuestionTimer(code: string) {
    const existing = this.questionTimers.get(code);
    if (existing) {
      clearTimeout(existing);
      this.questionTimers.delete(code);
    }
  }

  private scheduleQuestionTimeout(room: InternalRoom, delayMs: number) {
    this.clearQuestionTimer(room.code);
    const expectedStartedAt = room.questionStartedAt;
    const expectedQuestionIndex = room.currentQuestionIndex;
    const timer = setTimeout(() => {
      this.questionTimers.delete(room.code);
      if (
        room.status === 'question' &&
        !room.isPaused &&
        room.questionStartedAt === expectedStartedAt &&
        room.currentQuestionIndex === expectedQuestionIndex
      ) {
        this.revealCurrentQuestion(room);
      }
    }, Math.max(50, delayMs));
    this.questionTimers.set(room.code, timer);
  }

  private scheduleLobbyTimeout(room: InternalRoom, delayMs: number) {
    this.clearLobbyTimer(room.code);
    const expectedClosesAt = room.lobbyClosesAt;
    const timer = setTimeout(() => {
      this.lobbyTimers.delete(room.code);
      if (room.status === 'lobby' && room.lobbyClosesAt === expectedClosesAt) {
        this.handleLobbyTimerExpired(room);
      }
    }, Math.max(50, delayMs));
    this.lobbyTimers.set(room.code, timer);
  }

  private handleLobbyTimerExpired(room: InternalRoom) {
    this.clearLobbyTimer(room.code);
    room.lobbyClosesAt = null;

    if (room.status !== 'lobby') return;

    const readyPlayers = this.getReadyPlayers(room);
    let canAutoStart = room.questions.length >= MIN_QUESTIONS && readyPlayers.length > 0;
    if (canAutoStart && this.validateTeamSetup(room)) {
      canAutoStart = false;
    }
    if (canAutoStart && room.playMode === 'team') {
      const stateA = this.computeTeamVoteState(room, 'A');
      const stateB = this.computeTeamVoteState(room, 'B');
      if (!stateA.repPlayerId || !stateB.repPlayerId) {
        canAutoStart = false;
      }
    }

    room.lobbyEntryLocked = false;
    room.lobbyTimerDurationSec = null;

    if (canAutoStart) {
      this.startGame(room.hostToken);
    } else {
      // Keep the room open so players can still join with the same link until the host starts
      this.touch(room);
      this.broadcastRoomState(room);
    }
  }

  private getReadyPlayers(room: InternalRoom): InternalPlayer[] {
    if (room.status !== 'setup' && room.status !== 'lobby') {
      return Array.from(room.players.values());
    }
    return Array.from(room.players.values()).filter((p) => p.readyForRound);
  }

  public getReadyPlayerCount(room: InternalRoom): number {
    return this.getReadyPlayers(room).length;
  }

  private computeTeamVoteState(
    room: InternalRoom,
    team: TeamId,
  ): {
    members: InternalPlayer[];
    repPlayerId: string | null;
    status: TeamVoteSummary['status'];
    tiedPlayerIds: string[];
    voteCounts: Map<string, number>;
  } {
    const members = this.getReadyPlayers(room).filter((p) => p.team === team);
    const memberIds = new Set(members.map((m) => m.id));
    const voteCounts = new Map<string, number>();
    for (const m of members) voteCounts.set(m.id, 0);

    for (const m of members) {
      if (m.votedForPlayerId && memberIds.has(m.votedForPlayerId)) {
        voteCounts.set(m.votedForPlayerId, (voteCounts.get(m.votedForPlayerId) ?? 0) + 1);
      }
    }

    if (members.length === 0) {
      return { members, repPlayerId: null, status: 'waiting', tiedPlayerIds: [], voteCounts };
    }

    if (members.length === 1) {
      return {
        members,
        repPlayerId: members[0].id,
        status: 'solo',
        tiedPlayerIds: [],
        voteCounts,
      };
    }

    const explicitRep = room.teamRepIds[team];
    if (explicitRep && memberIds.has(explicitRep)) {
      return {
        members,
        repPlayerId: explicitRep,
        status: 'selected',
        tiedPlayerIds: [],
        voteCounts,
      };
    }

    let maxVotes = 0;
    for (const count of voteCounts.values()) {
      if (count > maxVotes) maxVotes = count;
    }

    if (maxVotes === 0) {
      return { members, repPlayerId: null, status: 'waiting', tiedPlayerIds: [], voteCounts };
    }

    const leaders = members.filter((m) => (voteCounts.get(m.id) ?? 0) === maxVotes);
    if (leaders.length === 1) {
      return {
        members,
        repPlayerId: leaders[0].id,
        status: 'selected',
        tiedPlayerIds: [],
        voteCounts,
      };
    }

    return {
      members,
      repPlayerId: null,
      status: 'tied',
      tiedPlayerIds: leaders.map((l) => l.id),
      voteCounts,
    };
  }

  private buildTeamVoteSummaries(room: InternalRoom): TeamVoteSummary[] {
    if (room.playMode !== 'team') return [];
    const stateA = this.computeTeamVoteState(room, 'A');
    const stateB = this.computeTeamVoteState(room, 'B');
    return [
      {
        team: 'A',
        name: room.teamAName || 'Team 1',
        memberCount: stateA.members.length,
        repPlayerId: stateA.repPlayerId,
        status: stateA.status,
        tiedPlayerIds: stateA.tiedPlayerIds,
      },
      {
        team: 'B',
        name: room.teamBName || 'Team 2',
        memberCount: stateB.members.length,
        repPlayerId: stateB.repPlayerId,
        status: stateB.status,
        tiedPlayerIds: stateB.tiedPlayerIds,
      },
    ];
  }

  private getActiveRepSet(room: InternalRoom): Set<string> {
    if (room.playMode !== 'team') return new Set();
    const ids = new Set<string>();
    const repA = this.computeTeamVoteState(room, 'A').repPlayerId;
    const repB = this.computeTeamVoteState(room, 'B').repPlayerId;
    if (repA) ids.add(repA);
    if (repB) ids.add(repB);
    return ids;
  }

  private clearPlayerVotesAndRep(room: InternalRoom, playerId: string) {
    for (const p of room.players.values()) {
      if (p.votedForPlayerId === playerId) {
        p.votedForPlayerId = null;
      }
    }
    const target = room.players.get(playerId);
    if (target) {
      target.votedForPlayerId = null;
    }
    if (room.teamRepIds.A === playerId) room.teamRepIds.A = null;
    if (room.teamRepIds.B === playerId) room.teamRepIds.B = null;
  }

  public createRoom(): { code: string; hostToken: string } {
    this.sweepExpiredRooms();
    const existingCodes = new Set(this.roomsByCode.keys());
    const code = generateRoomCode(existingCodes);
    const hostToken = crypto.randomBytes(16).toString('hex');
    const now = Date.now();

    const room: InternalRoom = {
      id: crypto.randomUUID(),
      code,
      hostToken,
      title: 'Untitled round',
      roundNumber: 1,
      status: 'setup',
      playMode: 'individual',
      teamAName: null,
      teamBName: null,
      teamRepIds: { A: null, B: null },
      lobbyClosesAt: null,
      lobbyTimerDurationSec: null,
      lobbyEntryLocked: false,
      questions: [],
      currentQuestionIndex: 0,
      questionStartedAt: null,
      isPaused: false,
      pausedRemainingMs: null,
      players: new Map(),
      spectators: new Map(),
      answers: [],
      revealedWinningIndices: {},
      createdAt: now,
      updatedAt: now,
    };

    this.roomsByCode.set(code, room);
    this.roomsByHostToken.set(hostToken, room);
    this.scheduleSave();
    return { code, hostToken };
  }

  public getRoomByCode(code: string): InternalRoom | null {
    const normalized = code.trim().toUpperCase();
    const room = this.roomsByCode.get(normalized);
    if (!room) return null;
    if (Date.now() - room.updatedAt > ROOM_TTL_MS) {
      this.destroyRoom(
        room,
        "That round's already wrapped up. Ask the host to start a new one.",
      );
      return null;
    }
    return room;
  }

  public getRoomByHostToken(hostToken: string): InternalRoom | null {
    const room = this.roomsByHostToken.get(hostToken.trim());
    if (!room) return null;
    if (Date.now() - room.updatedAt > ROOM_TTL_MS) {
      this.destroyRoom(
        room,
        "That round's already wrapped up. Ask the host to start a new one.",
      );
      return null;
    }
    return room;
  }

  public joinPlayer(
    code: string,
    rawName: string,
    existingPlayerId?: string,
    rawTeam?: TeamId,
  ):
    | { ok: true; playerId: string; name: string; code: string; team: TeamId | null }
    | {
        ok: false;
        error: string;
        needsTeam?: boolean;
        gameStarted?: boolean;
        roomTitle?: string;
        roomStatus?: RoomStatus;
        playMode?: PlayMode;
        currentQuestionNumber?: number;
        totalQuestions?: number;
        playersCount?: number;
      } {
    const room = this.getRoomByCode(code);
    if (!room) {
      return {
        ok: false,
        error: "That code didn't work. Double-check with the host — codes are 5–6 letters.",
      };
    }

    const validTeam: TeamId | null = rawTeam === 'A' || rawTeam === 'B' ? rawTeam : null;

    if (existingPlayerId) {
      const existing = room.players.get(existingPlayerId);
      if (existing) {
        existing.lastSeen = Date.now();
        if (room.status === 'setup' || room.status === 'lobby') {
          existing.readyForRound = true;
        }
        if (room.playMode === 'team' && existing.team === null && validTeam) {
          existing.team = validTeam;
        }
        this.touch(room);
        this.broadcastRoomState(room);
        return {
          ok: true,
          playerId: existing.id,
          name: existing.name,
          code: room.code,
          team: existing.team,
        };
      }
    }

    // Keep joining open for everyone while the round has not started yet
    const isOpenForNewPlayers = room.status === 'setup' || room.status === 'lobby';
    if (!isOpenForNewPlayers) {
      return {
        ok: false,
        error:
          room.status === 'finished'
            ? 'This round just wrapped — check back when the host opens the next one.'
            : 'This round is already underway.',
        gameStarted: true,
        roomTitle: room.title,
        roomStatus: room.status,
        playMode: room.playMode,
        currentQuestionNumber: room.currentQuestionIndex + 1,
        totalQuestions: room.questions.length,
        playersCount: this.getReadyPlayerCount(room),
      };
    }

    if (room.playMode === 'team' && !validTeam) {
      return {
        ok: false,
        error: 'Pick a team first.',
        needsTeam: true,
      };
    }

    const desired = sanitizeDisplayName(rawName);
    const existingNames = new Set([
      ...Array.from(room.players.values()).map((p) => p.name),
      ...Array.from(room.spectators.values()).map((s) => s.name),
    ]);
    const finalName = dedupeName(desired, existingNames);
    const player: InternalPlayer = {
      id: crypto.randomUUID(),
      name: finalName,
      score: 0,
      lastSeen: Date.now(),
      lastPoints: 0,
      lastCorrect: null,
      team: room.playMode === 'team' ? validTeam : null,
      readyForRound: true,
      votedForPlayerId: null,
      lastCheerAt: 0,
    };

    room.players.set(player.id, player);
    this.syncSpectatorsBacking(room);
    this.touch(room);
    this.broadcastRoomState(room);
    return {
      ok: true,
      playerId: player.id,
      name: player.name,
      code: room.code,
      team: player.team,
    };
  }

  public joinSpectator(
    code: string,
    rawName: string,
    existingSpectatorId?: string,
    rawTeam?: TeamId,
  ):
    | {
        ok: true;
        spectatorId: string;
        name: string;
        code: string;
        team: TeamId | null;
        backingPlayerId: string | null;
      }
    | { ok: false; error: string; needsTeam?: boolean; teamModeOnly?: boolean } {
    const room = this.getRoomByCode(code);
    if (!room) {
      return {
        ok: false,
        error: "That code didn't work. Double-check with the host — codes are 5–6 letters.",
      };
    }

    if (room.playMode !== 'team') {
      return {
        ok: false,
        error: 'Cheering is only available in Team Mode.',
        teamModeOnly: true,
      };
    }

    const validTeam: TeamId | null = rawTeam === 'A' || rawTeam === 'B' ? rawTeam : null;

    if (existingSpectatorId) {
      const existing = room.spectators.get(existingSpectatorId);
      if (existing) {
        existing.lastSeen = Date.now();
        if (validTeam) {
          existing.team = validTeam;
        }
        this.syncSpectatorsBacking(room);
        this.touch(room);
        this.broadcastRoomState(room);
        return {
          ok: true,
          spectatorId: existing.id,
          name: existing.name,
          code: room.code,
          team: existing.team,
          backingPlayerId: existing.backingPlayerId,
        };
      }
    }

    if (!validTeam) {
      return {
        ok: false,
        error: 'Pick which team you are cheering for.',
        needsTeam: true,
      };
    }

    const desired = sanitizeDisplayName(rawName || 'Fan');
    const existingNames = new Set([
      ...Array.from(room.players.values()).map((p) => p.name),
      ...Array.from(room.spectators.values()).map((s) => s.name),
    ]);
    const finalName = dedupeName(desired, existingNames);

    const backingPlayerId = this.findDefaultPlayerForTeam(room, validTeam);
    const spectator: InternalSpectator = {
      id: crypto.randomUUID(),
      name: finalName,
      team: validTeam,
      backingPlayerId,
      lastSeen: Date.now(),
      lastCheerAt: 0,
    };

    room.spectators.set(spectator.id, spectator);
    this.touch(room);
    this.broadcastRoomState(room);
    return {
      ok: true,
      spectatorId: spectator.id,
      name: spectator.name,
      code: room.code,
      team: spectator.team,
      backingPlayerId: spectator.backingPlayerId,
    };
  }

  public registerHostSocket(hostToken: string, ws: WebSocket): InternalRoom | null {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return null;

    let set = this.hostSockets.get(room.code);
    if (!set) {
      set = new Set();
      this.hostSockets.set(room.code, set);
    }
    set.add(ws);

    // If game was paused because host disconnected, resume smoothly
    if (room.status === 'question' && room.isPaused && room.pausedRemainingMs !== null) {
      const q = room.questions[room.currentQuestionIndex];
      if (q) {
        const totalMs = q.timeLimitSec * 1000;
        const remaining = Math.max(0, room.pausedRemainingMs);
        room.isPaused = false;
        room.questionStartedAt = Date.now() - (totalMs - remaining);
        room.pausedRemainingMs = null;
        if (remaining <= 0) {
          this.revealCurrentQuestion(room);
        } else {
          this.scheduleQuestionTimeout(room, remaining);
          this.touch(room);
          this.broadcastRoomState(room);
        }
      }
    } else {
      this.sendHostState(room, ws);
    }

    return room;
  }

  public unregisterHostSocket(code: string, ws: WebSocket) {
    const set = this.hostSockets.get(code);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      this.hostSockets.delete(code);
      const room = this.roomsByCode.get(code);
      if (room && room.status === 'question' && !room.isPaused && room.questionStartedAt) {
        const q = room.questions[room.currentQuestionIndex];
        if (q) {
          this.clearQuestionTimer(room.code);
          const elapsed = Date.now() - room.questionStartedAt;
          const remaining = Math.max(0, q.timeLimitSec * 1000 - elapsed);
          room.isPaused = true;
          room.pausedRemainingMs = remaining;
          this.touch(room);
          this.broadcastRoomState(room);
        }
      }
    }
  }

  public registerPlayerSocket(code: string, playerId: string, ws: WebSocket): InternalRoom | null {
    const room = this.getRoomByCode(code);
    if (!room) return null;
    const player = room.players.get(playerId);
    if (!player) return null;

    player.lastSeen = Date.now();
    let codeMap = this.playerSockets.get(room.code);
    if (!codeMap) {
      codeMap = new Map();
      this.playerSockets.set(room.code, codeMap);
    }
    let set = codeMap.get(playerId);
    if (!set) {
      set = new Set();
      codeMap.set(playerId, set);
    }
    set.add(ws);

    this.broadcastRoomState(room);
    return room;
  }

  public unregisterPlayerSocket(code: string, playerId: string, ws: WebSocket) {
    const codeMap = this.playerSockets.get(code);
    if (!codeMap) return;
    const set = codeMap.get(playerId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      codeMap.delete(playerId);
    }
    const room = this.roomsByCode.get(code);
    if (room) {
      this.broadcastRoomState(room);
    }
  }

  public registerSpectatorSocket(
    code: string,
    spectatorId: string,
    ws: WebSocket,
  ): InternalRoom | null {
    const room = this.getRoomByCode(code);
    if (!room || room.playMode !== 'team') return null;
    const spectator = room.spectators.get(spectatorId);
    if (!spectator) return null;

    spectator.lastSeen = Date.now();
    this.syncSpectatorsBacking(room);

    let codeMap = this.spectatorSockets.get(room.code);
    if (!codeMap) {
      codeMap = new Map();
      this.spectatorSockets.set(room.code, codeMap);
    }
    let set = codeMap.get(spectatorId);
    if (!set) {
      set = new Set();
      codeMap.set(spectatorId, set);
    }
    set.add(ws);

    const view = this.getSpectatorView(room, spectatorId);
    if (view && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'spectator:state', payload: view }));
    }
    this.sendHostViewToAll(room);
    return room;
  }

  public unregisterSpectatorSocket(code: string, spectatorId: string, ws: WebSocket) {
    const codeMap = this.spectatorSockets.get(code);
    if (!codeMap) return;
    const set = codeMap.get(spectatorId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      codeMap.delete(spectatorId);
    }
    const room = this.roomsByCode.get(code);
    if (room) {
      this.sendHostViewToAll(room);
    }
  }

  private findDefaultPlayerForTeam(room: InternalRoom, team: TeamId | null): string | null {
    if (!team || room.playMode !== 'team') return null;
    const voteState = this.computeTeamVoteState(room, team);
    if (voteState.repPlayerId) return voteState.repPlayerId;
    for (const player of this.getReadyPlayers(room)) {
      if (player.team === team) return player.id;
    }
    return null;
  }

  private syncSpectatorsBacking(room: InternalRoom) {
    if (room.playMode !== 'team') return;
    for (const spectator of room.spectators.values()) {
      const repId = spectator.team ? this.computeTeamVoteState(room, spectator.team).repPlayerId : null;
      if (repId) {
        spectator.backingPlayerId = repId;
        continue;
      }
      const backed = spectator.backingPlayerId
        ? room.players.get(spectator.backingPlayerId)
        : undefined;
      if (!backed || (spectator.team !== null && backed.team !== spectator.team)) {
        spectator.backingPlayerId = null;
      }
      if (!spectator.backingPlayerId && spectator.team) {
        spectator.backingPlayerId = this.findDefaultPlayerForTeam(room, spectator.team);
      }
    }
  }

  private clearRemovedPlayerFromSpectators(room: InternalRoom, playerId: string) {
    for (const spectator of room.spectators.values()) {
      if (spectator.backingPlayerId === playerId) {
        spectator.backingPlayerId = null;
      }
    }
    this.syncSpectatorsBacking(room);
  }

  private clearSpectatorsOnIndividualSwitch(room: InternalRoom) {
    if (room.spectators.size === 0) return;
    room.spectators.clear();
    const spMap = this.spectatorSockets.get(room.code);
    if (spMap) {
      const notice = JSON.stringify({
        type: 'kicked',
        message: 'Host switched to Individual Mode — cheering is only for Team Mode.',
      });
      for (const sockets of spMap.values()) {
        for (const ws of sockets) {
          if (ws.readyState === 1) ws.send(notice);
        }
      }
      this.spectatorSockets.delete(room.code);
    }
  }

  private isPlayerConnected(code: string, playerId: string): boolean {
    const codeMap = this.playerSockets.get(code);
    if (!codeMap) return false;
    const set = codeMap.get(playerId);
    if (!set) return false;
    for (const ws of set) {
      if (ws.readyState === 1) return true;
    }
    return false;
  }

  private isSpectatorConnected(code: string, spectatorId: string): boolean {
    const codeMap = this.spectatorSockets.get(code);
    if (!codeMap) return false;
    const set = codeMap.get(spectatorId);
    if (!set) return false;
    for (const ws of set) {
      if (ws.readyState === 1) return true;
    }
    return false;
  }

  public setTitle(hostToken: string, rawTitle: string): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    const clean = rawTitle.trim().slice(0, 60);
    room.title = clean || 'Untitled round';
    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public setPlayMode(
    hostToken: string,
    playMode: PlayMode,
    rawTeamAName?: string | null,
    rawTeamBName?: string | null,
  ): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.status !== 'setup' && room.status !== 'lobby' && room.status !== 'finished') {
      return { ok: false, error: 'Cannot change play mode while a round is active.' };
    }

    const prevMode = room.playMode;
    const nextMode: PlayMode = playMode === 'team' ? 'team' : 'individual';
    room.playMode = nextMode;

    if (nextMode === 'individual') {
      room.teamAName = null;
      room.teamBName = null;
      room.teamRepIds = { A: null, B: null };
      for (const player of room.players.values()) {
        player.team = null;
        player.votedForPlayerId = null;
      }
      this.clearSpectatorsOnIndividualSwitch(room);
    } else {
      room.teamAName = sanitizeTeamName(rawTeamAName);
      room.teamBName = sanitizeTeamName(rawTeamBName);
      if (prevMode === 'individual') {
        room.teamRepIds = { A: null, B: null };
        for (const player of room.players.values()) {
          player.team = null;
          player.votedForPlayerId = null;
        }
      }
    }

    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public setQuestions(hostToken: string, inputs: QuestionInput[]): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.status !== 'setup' && room.status !== 'lobby' && room.status !== 'finished') {
      return { ok: false, error: 'Cannot edit questions while a question is active.' };
    }
    if (inputs.length > MAX_QUESTIONS) {
      return {
        ok: false,
        error: `That's the max — ${MAX_QUESTIONS} questions per round. Trim one to add another.`,
      };
    }
    room.questions = sanitizeQuestions(inputs);
    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  private validateTeamSetup(room: InternalRoom): string | null {
    if (room.playMode !== 'team') return null;
    if (!room.teamAName || !room.teamBName) {
      return 'Start round (name both teams first)';
    }
    if (room.teamAName.toLowerCase() === room.teamBName.toLowerCase()) {
      return 'Give the teams different names.';
    }
    return null;
  }

  public openLobby(hostToken: string): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.questions.length < MIN_QUESTIONS) {
      return {
        ok: false,
        error: `Almost there — you need at least ${MIN_QUESTIONS} questions to start. You've got ${room.questions.length}.`,
      };
    }
    const teamErr = this.validateTeamSetup(room);
    if (teamErr) {
      return { ok: false, error: teamErr };
    }
    room.status = 'lobby';
    room.lobbyEntryLocked = false;
    if (room.lobbyTimerDurationSec && !room.lobbyClosesAt) {
      room.lobbyClosesAt = Date.now() + room.lobbyTimerDurationSec * 1000;
      this.scheduleLobbyTimeout(room, room.lobbyTimerDurationSec * 1000);
    }
    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public setLobbyTimer(
    hostToken: string,
    durationSec: number | null,
  ): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.status !== 'setup' && room.status !== 'lobby') {
      return { ok: false, error: 'Lobby timer can only be changed before the round starts.' };
    }

    this.clearLobbyTimer(room.code);
    room.lobbyEntryLocked = false;

    if (durationSec === null || !Number.isFinite(durationSec) || durationSec <= 0) {
      room.lobbyClosesAt = null;
      room.lobbyTimerDurationSec = null;
      this.touch(room);
      this.broadcastRoomState(room);
      return { ok: true };
    }

    const clampedSec = Math.max(15, Math.min(1800, Math.round(durationSec)));
    room.lobbyTimerDurationSec = clampedSec;
    if (room.status === 'lobby') {
      const delayMs = clampedSec * 1000;
      room.lobbyClosesAt = Date.now() + delayMs;
      this.scheduleLobbyTimeout(room, delayMs);
    } else {
      room.lobbyClosesAt = null;
    }

    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public extendLobbyTimer(
    hostToken: string,
    addSec: number,
  ): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.status !== 'lobby') {
      return { ok: false, error: 'Can only extend waiting timer in the lobby.' };
    }

    const clampedAdd = Math.max(15, Math.min(600, Math.round(addSec)));
    const now = Date.now();
    const base = room.lobbyClosesAt && room.lobbyClosesAt > now ? room.lobbyClosesAt : now;
    const nextClosesAt = base + clampedAdd * 1000;
    const totalRemainingSec = Math.max(15, Math.ceil((nextClosesAt - now) / 1000));

    room.lobbyClosesAt = nextClosesAt;
    room.lobbyTimerDurationSec = Math.max(room.lobbyTimerDurationSec ?? totalRemainingSec, totalRemainingSec);
    room.lobbyEntryLocked = false;
    this.scheduleLobbyTimeout(room, nextClosesAt - now);

    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public editQuestions(hostToken: string): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    const comingFromFinished = room.status === 'finished';
    this.clearLobbyTimer(room.code);
    this.clearQuestionTimer(room.code);
    room.lobbyClosesAt = null;
    room.lobbyEntryLocked = false;
    if (comingFromFinished) {
      this.prepareNextRoundCheckIn(room);
    }
    room.status = 'setup';
    room.isPaused = false;
    room.pausedRemainingMs = null;
    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  private prepareNextRoundCheckIn(room: InternalRoom) {
    room.roundNumber += 1;
    room.answers = [];
    room.revealedWinningIndices = {};
    room.currentQuestionIndex = 0;
    room.questionStartedAt = null;
    room.teamRepIds = { A: null, B: null };
    for (const player of room.players.values()) {
      player.score = 0;
      player.lastPoints = 0;
      player.lastCorrect = null;
      player.readyForRound = false;
      player.votedForPlayerId = null;
    }
  }

  public startGame(hostToken: string): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.questions.length < MIN_QUESTIONS) {
      return {
        ok: false,
        error: `Almost there — you need at least ${MIN_QUESTIONS} questions to start. You've got ${room.questions.length}.`,
      };
    }

    const teamErr = this.validateTeamSetup(room);
    if (teamErr) {
      return { ok: false, error: teamErr };
    }

    const readyPlayers = this.getReadyPlayers(room);
    if (readyPlayers.length === 0) {
      return {
        ok: false,
        error: 'Waiting for at least 1 player to check in before starting.',
      };
    }

    let chosenRepA: string | null = null;
    let chosenRepB: string | null = null;
    if (room.playMode === 'team') {
      const stateA = this.computeTeamVoteState(room, 'A');
      const stateB = this.computeTeamVoteState(room, 'B');
      if (stateA.members.length === 0 || stateB.members.length === 0) {
        return {
          ok: false,
          error:
            'Only one team has members. Add someone to the other side, or switch to Individual.',
        };
      }
      const nameA = room.teamAName || 'Team 1';
      const nameB = room.teamBName || 'Team 2';
      if (!stateA.repPlayerId) {
        return {
          ok: false,
          error:
            stateA.status === 'tied'
              ? `${nameA} are tied — break the tie or tap Set rep.`
              : `${nameA} haven't voted for their rep yet.`,
        };
      }
      if (!stateB.repPlayerId) {
        return {
          ok: false,
          error:
            stateB.status === 'tied'
              ? `${nameB} are tied — break the tie or tap Set rep.`
              : `${nameB} haven't voted for their rep yet.`,
        };
      }
      chosenRepA = stateA.repPlayerId;
      chosenRepB = stateB.repPlayerId;
    }

    // Drop previous-round players who did not confirm check-in so AFK players don't drag the round
    const unconfirmedIds: string[] = [];
    for (const player of room.players.values()) {
      if (!player.readyForRound) {
        unconfirmedIds.push(player.id);
      }
    }
    if (unconfirmedIds.length > 0) {
      const codeMap = this.playerSockets.get(room.code);
      const notice = JSON.stringify({
        type: 'kicked',
        message: `Round ${room.roundNumber} started while you were away. Use the same link to jump in next round.`,
      });
      for (const pid of unconfirmedIds) {
        room.players.delete(pid);
        this.clearPlayerVotesAndRep(room, pid);
        this.clearRemovedPlayerFromSpectators(room, pid);
        const sockets = codeMap?.get(pid);
        if (sockets) {
          for (const ws of sockets) {
            if (ws.readyState === 1) ws.send(notice);
            try {
              ws.close(1000, 'Did not check in for round');
            } catch {
              // ignore close error
            }
          }
          codeMap?.delete(pid);
        }
      }
    }

    if (room.playMode === 'team') {
      room.teamRepIds = { A: chosenRepA, B: chosenRepB };
      this.syncSpectatorsBacking(room);
    } else {
      room.teamRepIds = { A: null, B: null };
    }

    this.clearLobbyTimer(room.code);
    room.lobbyClosesAt = null;
    room.lobbyTimerDurationSec = null;
    room.lobbyEntryLocked = false;

    // Reset scores & answers for a clean run
    room.answers = [];
    room.revealedWinningIndices = {};
    for (const player of room.players.values()) {
      player.score = 0;
      player.lastPoints = 0;
      player.lastCorrect = null;
      player.readyForRound = true;
    }

    room.currentQuestionIndex = 0;
    this.beginQuestion(room);
    return { ok: true };
  }

  private beginQuestion(room: InternalRoom) {
    const q = room.questions[room.currentQuestionIndex];
    if (!q) {
      this.finishGame(room);
      return;
    }
    for (const player of room.players.values()) {
      player.lastPoints = 0;
      player.lastCorrect = null;
    }
    room.status = 'question';
    room.questionStartedAt = Date.now();
    room.isPaused = false;
    room.pausedRemainingMs = null;
    this.scheduleQuestionTimeout(room, q.timeLimitSec * 1000);
    this.touch(room);
    this.broadcastRoomState(room);
  }

  private revealCurrentQuestion(room: InternalRoom) {
    this.clearQuestionTimer(room.code);
    const q = room.questions[room.currentQuestionIndex];
    if (q) {
      if (q.scoring === 'majority') {
        const counts = new Array<number>(q.options.length).fill(0);
        const currentAnswers = room.answers.filter(
          (a) => a.questionIndex === room.currentQuestionIndex,
        );
        for (const ans of currentAnswers) {
          if (ans.choiceIndex >= 0 && ans.choiceIndex < counts.length) {
            counts[ans.choiceIndex] += 1;
          }
        }
        const maxVotes = counts.length > 0 ? Math.max(...counts) : 0;
        const winningIndices =
          maxVotes > 0
            ? counts
                .map((count, idx) => (count === maxVotes ? idx : -1))
                .filter((idx) => idx >= 0)
            : [];

        room.revealedWinningIndices[room.currentQuestionIndex] = winningIndices;

        for (const ans of currentAnswers) {
          const won = winningIndices.includes(ans.choiceIndex);
          ans.isCorrect = won;
          ans.speedBonus = won ? ans.speedBonus : 0;
          ans.points = won ? 100 + ans.speedBonus : 0;

          const player = room.players.get(ans.playerId);
          if (player) {
            player.score += ans.points;
            player.lastPoints = ans.points;
            player.lastCorrect = won;
          }
        }
      } else {
        room.revealedWinningIndices[room.currentQuestionIndex] = [q.correctIndex];
      }
    }

    room.status = 'reveal';
    room.isPaused = false;
    room.pausedRemainingMs = null;
    this.touch(room);
    this.broadcastRoomState(room);
  }

  public revealNow(hostToken: string): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.status !== 'question') return { ok: false, error: 'No active question.' };
    this.revealCurrentQuestion(room);
    return { ok: true };
  }

  public skipQuestion(hostToken: string): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.status !== 'question') return { ok: false, error: 'No active question.' };
    this.clearQuestionTimer(room.code);
    if (room.currentQuestionIndex + 1 < room.questions.length) {
      room.currentQuestionIndex += 1;
      this.beginQuestion(room);
    } else {
      this.finishGame(room);
    }
    return { ok: true };
  }

  public nextQuestion(hostToken: string): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.status !== 'reveal') return { ok: false, error: 'Not in reveal state.' };

    if (room.currentQuestionIndex + 1 < room.questions.length) {
      room.currentQuestionIndex += 1;
      this.beginQuestion(room);
    } else {
      this.finishGame(room);
    }
    return { ok: true };
  }

  private finishGame(room: InternalRoom) {
    this.clearLobbyTimer(room.code);
    this.clearQuestionTimer(room.code);
    room.lobbyClosesAt = null;
    room.lobbyEntryLocked = false;
    room.status = 'finished';
    room.isPaused = false;
    room.pausedRemainingMs = null;
    this.touch(room);
    this.broadcastRoomState(room);
  }

  public endGame(hostToken: string): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    this.finishGame(room);
    return { ok: true };
  }

  public playAgain(hostToken: string): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    this.clearLobbyTimer(room.code);
    this.clearQuestionTimer(room.code);
    room.lobbyClosesAt = null;
    room.lobbyTimerDurationSec = null;
    room.lobbyEntryLocked = false;
    this.prepareNextRoundCheckIn(room);
    room.isPaused = false;
    room.pausedRemainingMs = null;
    room.status = 'lobby';
    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public confirmPlayerForRound(
    code: string,
    playerId: string,
    rawTeam?: TeamId,
  ): { ok: boolean; error?: string } {
    const room = this.getRoomByCode(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    const player = room.players.get(playerId);
    if (!player) return { ok: false, error: 'Player not in room.' };
    if (room.status !== 'setup' && room.status !== 'lobby') {
      return { ok: true };
    }
    if (room.playMode === 'team') {
      const nextTeam: TeamId | null =
        rawTeam === 'A' || rawTeam === 'B' ? rawTeam : player.team;
      if (!nextTeam) {
        return { ok: false, error: 'Pick a team first.' };
      }
      if (player.team !== nextTeam) {
        this.clearPlayerVotesAndRep(room, playerId);
        player.team = nextTeam;
      }
    }
    player.readyForRound = true;
    player.lastSeen = Date.now();
    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public removePlayerVoluntarily(code: string, playerId: string): void {
    const room = this.getRoomByCode(code);
    if (!room) return;
    if (room.status !== 'setup' && room.status !== 'lobby') return;
    if (!room.players.has(playerId)) return;

    this.clearPlayerVotesAndRep(room, playerId);
    room.players.delete(playerId);
    this.clearRemovedPlayerFromSpectators(room, playerId);
    const codeMap = this.playerSockets.get(room.code);
    codeMap?.delete(playerId);
    this.touch(room);
    this.broadcastRoomState(room);
  }

  public voteTeamRep(
    code: string,
    voterId: string,
    targetPlayerId: string,
  ): { ok: boolean; error?: string } {
    const room = this.getRoomByCode(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.playMode !== 'team') {
      return { ok: false, error: 'Voting is only available in Team Mode.' };
    }
    if (room.status !== 'setup' && room.status !== 'lobby') {
      return { ok: false, error: 'Voting is closed once the round starts.' };
    }

    const voter = room.players.get(voterId);
    const target = room.players.get(targetPlayerId);
    if (!voter || !voter.readyForRound || !voter.team) {
      return { ok: false, error: 'Join a team before voting.' };
    }
    if (!target || !target.readyForRound || target.team !== voter.team) {
      return { ok: false, error: 'Pick someone on your own team.' };
    }

    voter.votedForPlayerId = target.id;
    voter.lastSeen = Date.now();
    room.teamRepIds[voter.team] = null;
    this.syncSpectatorsBacking(room);
    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public setTeamRep(
    hostToken: string,
    team: TeamId,
    playerId: string,
  ): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.playMode !== 'team') {
      return { ok: false, error: 'Room is not in team mode.' };
    }
    if (room.status !== 'setup' && room.status !== 'lobby') {
      return { ok: false, error: 'Team reps can only be changed before the round starts.' };
    }
    if (team !== 'A' && team !== 'B') {
      return { ok: false, error: 'Invalid team.' };
    }
    const target = room.players.get(playerId);
    if (!target || !target.readyForRound || target.team !== team) {
      return { ok: false, error: 'That player is not on this team.' };
    }

    room.teamRepIds[team] = target.id;
    this.syncSpectatorsBacking(room);
    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public playerCheer(code: string, playerId: string): { ok: boolean; error?: string } {
    const room = this.getRoomByCode(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.playMode !== 'team') {
      return { ok: false, error: 'Cheering is only available in Team Mode.' };
    }
    const sender = room.players.get(playerId);
    if (!sender || !sender.team) {
      return { ok: false, error: 'Join a team to cheer.' };
    }
    const repId = this.computeTeamVoteState(room, sender.team).repPlayerId;
    if (!repId) {
      return { ok: false, error: 'No rep selected for your team yet.' };
    }
    if (repId === sender.id) {
      return { ok: false, error: 'Your teammates cheer for you while you play.' };
    }
    const repPlayer = room.players.get(repId);
    if (!repPlayer) {
      return { ok: false, error: 'Team rep not found.' };
    }

    const now = Date.now();
    if (now - sender.lastCheerAt < 250) {
      return { ok: true };
    }
    sender.lastCheerAt = now;
    sender.lastSeen = now;

    const event: CheerEvent = {
      id: crypto.randomUUID(),
      spectatorId: sender.id,
      spectatorName: sender.name,
      playerId: repPlayer.id,
      playerName: repPlayer.name,
      playerTeam: repPlayer.team,
      createdAt: now,
    };

    this.broadcastCheerEvent(room.code, event);
    return { ok: true };
  }

  public setSpectatorTeam(
    code: string,
    spectatorId: string,
    team: TeamId,
  ): { ok: boolean; error?: string } {
    const room = this.getRoomByCode(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.playMode !== 'team') {
      return { ok: false, error: 'Cheering is only available in Team Mode.' };
    }
    const spectator = room.spectators.get(spectatorId);
    if (!spectator) return { ok: false, error: 'Spectator session not found.' };
    if (team !== 'A' && team !== 'B') {
      return { ok: false, error: 'Invalid team selected.' };
    }

    spectator.team = team;
    spectator.backingPlayerId = this.findDefaultPlayerForTeam(room, team);
    spectator.lastSeen = Date.now();
    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public setSpectatorBacking(
    code: string,
    spectatorId: string,
    playerId: string | null,
  ): { ok: boolean; error?: string } {
    const room = this.getRoomByCode(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.playMode !== 'team') {
      return { ok: false, error: 'Cheering is only available in Team Mode.' };
    }
    const spectator = room.spectators.get(spectatorId);
    if (!spectator) return { ok: false, error: 'Spectator session not found.' };

    if (playerId !== null) {
      const target = room.players.get(playerId);
      if (!target) {
        return { ok: false, error: 'That player is no longer in the room.' };
      }
      if (spectator.team && target.team !== spectator.team) {
        return { ok: false, error: 'Pick a player on your own team to cheer.' };
      }
      if (!spectator.team && target.team) {
        spectator.team = target.team;
      }
    }

    spectator.backingPlayerId = playerId;
    spectator.lastSeen = Date.now();
    this.touch(room);
    this.sendSpectatorState(room, spectatorId);
    this.sendHostViewToAll(room);
    return { ok: true };
  }

  public removeSpectatorVoluntarily(code: string, spectatorId: string): void {
    const room = this.getRoomByCode(code);
    if (!room) return;
    if (!room.spectators.has(spectatorId)) return;

    room.spectators.delete(spectatorId);
    const codeMap = this.spectatorSockets.get(room.code);
    codeMap?.delete(spectatorId);
    this.touch(room);
    this.broadcastRoomState(room);
  }

  public sendCheer(code: string, spectatorId: string): { ok: boolean; error?: string } {
    const room = this.getRoomByCode(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.playMode !== 'team') {
      return { ok: false, error: 'Cheering is only available in Team Mode.' };
    }
    const spectator = room.spectators.get(spectatorId);
    if (!spectator) return { ok: false, error: 'Spectator session not found.' };
    this.syncSpectatorsBacking(room);
    if (!spectator.backingPlayerId) {
      return { ok: false, error: 'Waiting for a player on your team to join.' };
    }
    const targetPlayer = room.players.get(spectator.backingPlayerId);
    if (!targetPlayer) {
      spectator.backingPlayerId = null;
      this.sendSpectatorState(room, spectatorId);
      return { ok: false, error: 'That player left — pick a teammate to cheer.' };
    }

    const now = Date.now();
    // Rate-limit bursts per spectator without writing anything to disk
    if (now - spectator.lastCheerAt < 250) {
      return { ok: true };
    }
    spectator.lastCheerAt = now;
    spectator.lastSeen = now;

    const event: CheerEvent = {
      id: crypto.randomUUID(),
      spectatorId: spectator.id,
      spectatorName: spectator.name,
      playerId: targetPlayer.id,
      playerName: targetPlayer.name,
      playerTeam: targetPlayer.team,
      createdAt: now,
    };

    this.broadcastCheerEvent(room.code, event);
    return { ok: true };
  }

  private broadcastCheerEvent(code: string, event: CheerEvent) {
    const payload = JSON.stringify({ type: 'cheer:burst', payload: event });

    const hSockets = this.hostSockets.get(code);
    if (hSockets) {
      for (const ws of hSockets) {
        if (ws.readyState === 1) ws.send(payload);
      }
    }

    const pMap = this.playerSockets.get(code);
    if (pMap) {
      for (const sockets of pMap.values()) {
        for (const ws of sockets) {
          if (ws.readyState === 1) ws.send(payload);
        }
      }
    }

    const spMap = this.spectatorSockets.get(code);
    if (spMap) {
      for (const sockets of spMap.values()) {
        for (const ws of sockets) {
          if (ws.readyState === 1) ws.send(payload);
        }
      }
    }
  }

  public kickPlayer(hostToken: string, playerId: string): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (!room.players.has(playerId)) return { ok: false, error: 'Player not found.' };

    this.clearPlayerVotesAndRep(room, playerId);
    room.players.delete(playerId);
    this.clearRemovedPlayerFromSpectators(room, playerId);
    room.answers = room.answers.filter((a) => a.playerId !== playerId);

    const codeMap = this.playerSockets.get(room.code);
    if (codeMap) {
      const sockets = codeMap.get(playerId);
      if (sockets) {
        const msg = JSON.stringify({
          type: 'kicked',
          message:
            'The host removed you from the lobby. No hard feelings. Ask them to let you back in.',
        });
        for (const ws of sockets) {
          if (ws.readyState === 1) ws.send(msg);
        }
        codeMap.delete(playerId);
      }
    }

    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public swapPlayerTeam(hostToken: string, playerId: string): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.playMode !== 'team') {
      return { ok: false, error: 'Room is not in team mode.' };
    }
    if (room.status !== 'setup' && room.status !== 'lobby') {
      return { ok: false, error: 'Teams can only be swapped before a round starts.' };
    }
    const player = room.players.get(playerId);
    if (!player) return { ok: false, error: 'Player not found.' };

    this.clearPlayerVotesAndRep(room, playerId);
    player.team = player.team === 'A' ? 'B' : 'A';
    this.syncSpectatorsBacking(room);
    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public setPlayerTeam(
    code: string,
    playerId: string,
    team: TeamId,
  ): { ok: boolean; error?: string } {
    const room = this.getRoomByCode(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.playMode !== 'team') {
      return { ok: false, error: 'Room is not in team mode.' };
    }
    if (room.status !== 'setup' && room.status !== 'lobby') {
      return { ok: false, error: 'Cannot switch teams after the round has started.' };
    }
    const player = room.players.get(playerId);
    if (!player) return { ok: false, error: 'Player not in room.' };
    if (team !== 'A' && team !== 'B') {
      return { ok: false, error: 'Invalid team selected.' };
    }

    if (player.team !== team) {
      this.clearPlayerVotesAndRep(room, playerId);
      player.team = team;
    }
    player.lastSeen = Date.now();
    this.syncSpectatorsBacking(room);
    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public cancelRoom(hostToken: string): { ok: boolean; error?: string } {
    const room = this.getRoomByHostToken(hostToken);
    if (!room) return { ok: false, error: 'Room not found.' };
    this.destroyRoom(
      room,
      "This room's closed. The host wrapped it up. Ask them for a new code.",
    );
    return { ok: true };
  }

  public submitAnswer(
    code: string,
    playerId: string,
    questionIndex: number,
    choiceIndex: number,
  ): { ok: boolean; error?: string } {
    const room = this.getRoomByCode(code);
    if (!room) return { ok: false, error: 'Room not found.' };
    const player = room.players.get(playerId);
    if (!player) return { ok: false, error: 'Player not in room.' };
    if (room.playMode === 'team') {
      const repId = player.team ? room.teamRepIds[player.team] : null;
      if (repId !== playerId) {
        return { ok: false, error: 'Only your elected team rep can lock in answers.' };
      }
    }
    if (room.status !== 'question') {
      return { ok: false, error: 'Answers are currently locked.' };
    }
    if (room.isPaused) {
      return { ok: false, error: 'Game is paused while waiting for the host.' };
    }
    if (questionIndex !== room.currentQuestionIndex) {
      return { ok: false, error: 'This question is no longer active.' };
    }

    const q = room.questions[room.currentQuestionIndex];
    if (!q || !room.questionStartedAt) {
      return { ok: false, error: 'Question not initialized.' };
    }
    if (choiceIndex < 0 || choiceIndex >= q.options.length) {
      return { ok: false, error: 'Invalid option selected.' };
    }

    const alreadyAnswered = room.answers.some(
      (a) => a.playerId === playerId && a.questionIndex === questionIndex,
    );
    if (alreadyAnswered) {
      return { ok: false, error: 'Answer already locked in.' };
    }

    const now = Date.now();
    const totalMs = q.timeLimitSec * 1000;
    const elapsedMs = now - room.questionStartedAt;
    if (elapsedMs > totalMs) {
      return { ok: false, error: 'Time is up for this question.' };
    }

    const remainingMs = Math.max(0, totalMs - elapsedMs);
    const speedBonusCandidate = Math.round(50 * (remainingMs / totalMs));

    if (q.scoring === 'majority') {
      const record: AnswerEntry = {
        playerId,
        questionIndex,
        choiceIndex,
        answeredAt: now,
        isCorrect: false,
        points: 0,
        speedBonus: speedBonusCandidate,
      };
      room.answers.push(record);
      player.lastSeen = now;
    } else {
      const isCorrect = choiceIndex === q.correctIndex;
      const speedBonus = isCorrect ? speedBonusCandidate : 0;
      const points = isCorrect ? 100 + speedBonus : 0;

      const record: AnswerEntry = {
        playerId,
        questionIndex,
        choiceIndex,
        answeredAt: now,
        isCorrect,
        points,
        speedBonus,
      };

      room.answers.push(record);
      player.score += points;
      player.lastPoints = points;
      player.lastCorrect = isCorrect;
      player.lastSeen = now;
    }

    this.touch(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  private getWinningIndicesForQuestion(room: InternalRoom, qIndex: number): number[] {
    const q = room.questions[qIndex];
    if (!q) return [];
    const saved = room.revealedWinningIndices[qIndex];
    if (Array.isArray(saved)) return saved;
    if (q.scoring === 'majority') return [];
    return [q.correctIndex];
  }

  private buildLeaderboard(room: InternalRoom): LeaderboardEntry[] {
    const activeRepIds = this.getActiveRepSet(room);
    const pool =
      room.playMode === 'team' && activeRepIds.size > 0
        ? Array.from(room.players.values()).filter((p) => activeRepIds.has(p.id))
        : Array.from(room.players.values());
    const sorted = pool.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.name.localeCompare(b.name);
    });
    return sorted.map((p, idx) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      rank: idx + 1,
      lastPoints: p.lastPoints,
      lastCorrect: p.lastCorrect,
      team: room.playMode === 'team' ? p.team : null,
    }));
  }

  private buildTeamScores(room: InternalRoom): TeamScoreEntry[] {
    if (room.playMode !== 'team') return [];
    const repAId = this.computeTeamVoteState(room, 'A').repPlayerId;
    const repBId = this.computeTeamVoteState(room, 'B').repPlayerId;
    const membersA: InternalPlayer[] = [];
    const membersB: InternalPlayer[] = [];
    for (const p of room.players.values()) {
      if (p.team === 'A' && (!repAId || p.id === repAId)) membersA.push(p);
      else if (p.team === 'B' && (!repBId || p.id === repBId)) membersB.push(p);
    }
    const totalA = membersA.reduce((sum, p) => sum + p.score, 0);
    const totalB = membersB.reduce((sum, p) => sum + p.score, 0);

    const entryA: TeamScoreEntry = {
      team: 'A',
      name: room.teamAName || 'Team 1',
      playerCount: membersA.length,
      total: totalA,
      average: membersA.length > 0 ? Math.round(totalA / membersA.length) : 0,
    };
    const entryB: TeamScoreEntry = {
      team: 'B',
      name: room.teamBName || 'Team 2',
      playerCount: membersB.length,
      total: totalB,
      average: membersB.length > 0 ? Math.round(totalB / membersB.length) : 0,
    };

    return [entryA, entryB].sort((a, b) => {
      if (b.average !== a.average) return b.average - a.average;
      return a.team === 'A' ? -1 : 1;
    });
  }

  public getHostView(room: InternalRoom): HostRoomView {
    const stateA = room.playMode === 'team' ? this.computeTeamVoteState(room, 'A') : null;
    const stateB = room.playMode === 'team' ? this.computeTeamVoteState(room, 'B') : null;
    const voteCounts = new Map<string, number>();
    if (stateA) {
      for (const [id, count] of stateA.voteCounts.entries()) voteCounts.set(id, count);
    }
    if (stateB) {
      for (const [id, count] of stateB.voteCounts.entries()) voteCounts.set(id, count);
    }
    const activeRepIds = new Set<string>();
    if (stateA?.repPlayerId) activeRepIds.add(stateA.repPlayerId);
    if (stateB?.repPlayerId) activeRepIds.add(stateB.repPlayerId);

    const players: PlayerPublic[] = Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      connected: this.isPlayerConnected(room.code, p.id),
      lastPoints: p.lastPoints,
      lastCorrect: p.lastCorrect,
      team: room.playMode === 'team' ? p.team : null,
      readyForRound: p.readyForRound,
      votedForPlayerId: room.playMode === 'team' ? p.votedForPlayerId : null,
      voteCount: room.playMode === 'team' ? (voteCounts.get(p.id) ?? 0) : 0,
      isTeamRep: room.playMode === 'team' ? activeRepIds.has(p.id) : false,
    }));

    const currentQ = room.questions[room.currentQuestionIndex];
    const currentAnswers = room.answers.filter(
      (a) => a.questionIndex === room.currentQuestionIndex,
    );
    const distribution = currentQ
      ? new Array<number>(currentQ.options.length).fill(0)
      : [];
    for (const ans of currentAnswers) {
      if (ans.choiceIndex >= 0 && ans.choiceIndex < distribution.length) {
        distribution[ans.choiceIndex] += 1;
      }
    }

    const showWinning = room.status === 'reveal' || room.status === 'finished';

    const spectators: SpectatorPublic[] = Array.from(room.spectators.values()).map((s) => ({
      id: s.id,
      name: s.name,
      team: room.playMode === 'team' ? s.team : null,
      backingPlayerId: s.backingPlayerId,
      connected: this.isSpectatorConnected(room.code, s.id),
    }));

    return {
      code: room.code,
      hostToken: room.hostToken,
      title: room.title,
      roundNumber: room.roundNumber,
      status: room.status,
      playMode: room.playMode,
      teamAName: room.teamAName,
      teamBName: room.teamBName,
      lobbyClosesAt: room.lobbyClosesAt,
      lobbyTimerDurationSec: room.lobbyTimerDurationSec,
      lobbyEntryLocked: room.lobbyEntryLocked,
      questions: room.questions,
      currentQuestionIndex: room.currentQuestionIndex,
      questionStartedAt: room.questionStartedAt,
      serverNow: Date.now(),
      isPaused: room.isPaused,
      pausedRemainingMs: room.pausedRemainingMs,
      players,
      spectators,
      spectatorCount: room.spectators.size,
      answeredPlayerIds: currentAnswers.map((a) => a.playerId),
      answerDistribution: distribution,
      currentWinningIndices: showWinning
        ? this.getWinningIndicesForQuestion(room, room.currentQuestionIndex)
        : [],
      leaderboard: this.buildLeaderboard(room),
      teamScores: this.buildTeamScores(room),
      teamVotes: this.buildTeamVoteSummaries(room),
      createdAt: room.createdAt,
      expiresAt: room.updatedAt + ROOM_TTL_MS,
    };
  }

  private buildPlayerSummary(room: InternalRoom, playerId: string): PlayerRoundSummary {
    const highestAnsweredIdx = room.answers.reduce(
      (max, a) => (a.questionIndex > max ? a.questionIndex : max),
      -1,
    );
    const questionsPlayed = Math.min(
      room.questions.length,
      Math.max(0, room.currentQuestionIndex + 1, highestAnsweredIdx + 1),
    );

    const outcomes: QuestionOutcome[] = [];
    let correctCount = 0;
    let currentStreak = 0;
    let bestStreak = 0;
    let fastestCount = 0;

    for (let qIdx = 0; qIdx < questionsPlayed; qIdx += 1) {
      const qAnswers = room.answers.filter((a) => a.questionIndex === qIdx);
      const myAns = qAnswers.find((a) => a.playerId === playerId);

      if (!myAns) {
        outcomes.push('skipped');
        currentStreak = 0;
        continue;
      }

      if (myAns.isCorrect) {
        outcomes.push('correct');
        correctCount += 1;
        currentStreak += 1;
        if (currentStreak > bestStreak) bestStreak = currentStreak;

        const correctAnswers = qAnswers.filter((a) => a.isCorrect);
        if (correctAnswers.length > 1) {
          const earliest = Math.min(...correctAnswers.map((a) => a.answeredAt));
          if (myAns.answeredAt === earliest) {
            fastestCount += 1;
          }
        }
      } else {
        outcomes.push('wrong');
        currentStreak = 0;
      }
    }

    return {
      questionsPlayed,
      correctCount,
      bestStreak,
      fastestCount,
      outcomes,
    };
  }

  public getPlayerView(room: InternalRoom, playerId: string): PlayerRoomView | null {
    const player = room.players.get(playerId);
    if (!player) return null;

    const stateA = room.playMode === 'team' ? this.computeTeamVoteState(room, 'A') : null;
    const stateB = room.playMode === 'team' ? this.computeTeamVoteState(room, 'B') : null;
    const voteCounts = new Map<string, number>();
    if (stateA) {
      for (const [id, count] of stateA.voteCounts.entries()) voteCounts.set(id, count);
    }
    if (stateB) {
      for (const [id, count] of stateB.voteCounts.entries()) voteCounts.set(id, count);
    }
    const activeRepIds = new Set<string>();
    if (stateA?.repPlayerId) activeRepIds.add(stateA.repPlayerId);
    if (stateB?.repPlayerId) activeRepIds.add(stateB.repPlayerId);

    const isMeRep = room.playMode === 'team' ? activeRepIds.has(playerId) : true;
    const myTeamRepId =
      room.playMode === 'team' && player.team
        ? (player.team === 'A' ? stateA?.repPlayerId : stateB?.repPlayerId) ?? null
        : null;

    const isFinished = room.status === 'finished';
    const leaderboard = isFinished ? this.buildLeaderboard(room) : [];
    const myRank = isFinished
      ? (leaderboard.find((l) => l.id === playerId)?.rank ??
          (myTeamRepId
            ? (leaderboard.find((l) => l.id === myTeamRepId)?.rank ?? leaderboard.length)
            : leaderboard.length))
      : null;

    const q = room.questions[room.currentQuestionIndex] ?? null;
    const showCorrect = room.status === 'reveal' || room.status === 'finished';
    const winningIndices = showCorrect
      ? this.getWinningIndicesForQuestion(room, room.currentQuestionIndex)
      : [];

    const currentCorrectAnswers = room.answers.filter(
      (a) => a.questionIndex === room.currentQuestionIndex && a.isCorrect,
    );
    const earliestCorrectTime =
      currentCorrectAnswers.length > 0
        ? Math.min(...currentCorrectAnswers.map((a) => a.answeredAt))
        : null;

    const buildAnswerPublic = (targetId: string) => {
      const ans = room.answers.find(
        (a) => a.playerId === targetId && a.questionIndex === room.currentQuestionIndex,
      );
      if (!ans) return null;
      return {
        choiceIndex: ans.choiceIndex,
        isCorrect: showCorrect ? ans.isCorrect : null,
        points: showCorrect ? ans.points : 0,
        speedBonus: showCorrect ? ans.speedBonus ?? Math.max(0, ans.points - 100) : 0,
        isFastest:
          showCorrect &&
          ans.isCorrect &&
          earliestCorrectTime !== null &&
          ans.answeredAt === earliestCorrectTime &&
          currentCorrectAnswers.length > 1,
      };
    };

    const myAnsPublic = buildAnswerPublic(playerId);
    const myTeamRepAnswer =
      room.playMode === 'team' && myTeamRepId ? buildAnswerPublic(myTeamRepId) : null;

    const answeredCount = room.answers.filter(
      (a) => a.questionIndex === room.currentQuestionIndex,
    ).length;

    const isPreGame = room.status === 'setup' || room.status === 'lobby';
    const playersCount =
      room.playMode === 'team' && !isPreGame && activeRepIds.size > 0
        ? activeRepIds.size
        : this.getReadyPlayerCount(room);

    return {
      code: room.code,
      title: room.title,
      roundNumber: room.roundNumber,
      status: room.status,
      playMode: room.playMode,
      teamAName: room.teamAName,
      teamBName: room.teamBName,
      lobbyClosesAt: room.lobbyClosesAt,
      lobbyTimerDurationSec: room.lobbyTimerDurationSec,
      lobbyEntryLocked: room.lobbyEntryLocked,
      me: {
        id: player.id,
        name: player.name,
        score: player.score,
        connected: this.isPlayerConnected(room.code, player.id),
        lastPoints: player.lastPoints,
        lastCorrect: player.lastCorrect,
        team: room.playMode === 'team' ? player.team : null,
        readyForRound: player.readyForRound,
        votedForPlayerId: room.playMode === 'team' ? player.votedForPlayerId : null,
        voteCount: room.playMode === 'team' ? (voteCounts.get(player.id) ?? 0) : 0,
        isTeamRep: room.playMode === 'team' ? activeRepIds.has(player.id) : false,
        rank: myRank,
      },
      currentQuestionIndex: room.currentQuestionIndex,
      currentQuestion: q
        ? {
            id: q.id,
            prompt: q.prompt,
            options: q.options,
            timeLimitSec: q.timeLimitSec,
            scoring: q.scoring,
            ...(showCorrect ? { correctIndex: q.correctIndex, winningIndices } : {}),
          }
        : null,
      questionStartedAt: room.questionStartedAt,
      serverNow: Date.now(),
      isPaused: room.isPaused,
      pausedRemainingMs: room.pausedRemainingMs,
      myAnswer: myAnsPublic,
      myTeamRepAnswer,
      playersCount,
      spectatorCount: room.spectators.size,
      answeredCount,
      players: this.getReadyPlayers(room).map((p) => ({
        id: p.id,
        name: p.name,
        score: isFinished ? p.score : 0,
        connected: this.isPlayerConnected(room.code, p.id),
        team: room.playMode === 'team' ? p.team : null,
        votedForPlayerId: room.playMode === 'team' ? p.votedForPlayerId : null,
        voteCount: room.playMode === 'team' ? (voteCounts.get(p.id) ?? 0) : 0,
        isTeamRep: room.playMode === 'team' ? activeRepIds.has(p.id) : false,
      })),
      topLeaderboard: isFinished ? leaderboard.slice(0, 5) : [],
      fullLeaderboard: isFinished ? leaderboard : [],
      teamScores: this.buildTeamScores(room),
      teamVotes: this.buildTeamVoteSummaries(room),
      mySummary:
        isFinished && isMeRep ? this.buildPlayerSummary(room, playerId) : null,
    };
  }

  public getSpectatorView(room: InternalRoom, spectatorId: string): SpectatorRoomView | null {
    const spectator = room.spectators.get(spectatorId);
    if (!spectator) return null;

    this.syncSpectatorsBacking(room);
    const activeRepIds = this.getActiveRepSet(room);

    const q = room.questions[room.currentQuestionIndex] ?? null;
    const showCorrect = room.status === 'reveal' || room.status === 'finished';
    const winningIndices = showCorrect
      ? this.getWinningIndicesForQuestion(room, room.currentQuestionIndex)
      : [];
    const currentAnswers = room.answers.filter(
      (a) => a.questionIndex === room.currentQuestionIndex,
    );
    const distribution = q ? new Array<number>(q.options.length).fill(0) : [];
    for (const ans of currentAnswers) {
      if (ans.choiceIndex >= 0 && ans.choiceIndex < distribution.length) {
        distribution[ans.choiceIndex] += 1;
      }
    }

    return {
      code: room.code,
      title: room.title,
      roundNumber: room.roundNumber,
      status: room.status,
      playMode: room.playMode,
      teamAName: room.teamAName,
      teamBName: room.teamBName,
      lobbyClosesAt: room.lobbyClosesAt,
      lobbyTimerDurationSec: room.lobbyTimerDurationSec,
      totalQuestions: room.questions.length,
      currentQuestionIndex: room.currentQuestionIndex,
      currentQuestion: q
        ? {
            id: q.id,
            prompt: q.prompt,
            options: q.options,
            timeLimitSec: q.timeLimitSec,
            scoring: q.scoring,
            ...(showCorrect ? { correctIndex: q.correctIndex, winningIndices } : {}),
          }
        : null,
      questionStartedAt: room.questionStartedAt,
      serverNow: Date.now(),
      isPaused: room.isPaused,
      pausedRemainingMs: room.pausedRemainingMs,
      me: {
        id: spectator.id,
        name: spectator.name,
        team: spectator.team,
        backingPlayerId: spectator.backingPlayerId,
      },
      players: this.getReadyPlayers(room).map((p) => ({
        id: p.id,
        name: p.name,
        score: showCorrect ? p.score : 0,
        connected: this.isPlayerConnected(room.code, p.id),
        team: room.playMode === 'team' ? p.team : null,
        isTeamRep: room.playMode === 'team' ? activeRepIds.has(p.id) : false,
      })),
      spectatorCount: room.spectators.size,
      answeredCount: currentAnswers.length,
      answerDistribution: showCorrect ? distribution : [],
      leaderboard: showCorrect ? this.buildLeaderboard(room) : [],
      teamScores: this.buildTeamScores(room),
    };
  }

  private sendHostState(room: InternalRoom, ws: WebSocket) {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'host:state', payload: this.getHostView(room) }));
    }
  }

  private sendHostViewToAll(room: InternalRoom) {
    const hSockets = this.hostSockets.get(room.code);
    if (hSockets && hSockets.size > 0) {
      const payload = JSON.stringify({ type: 'host:state', payload: this.getHostView(room) });
      for (const ws of hSockets) {
        if (ws.readyState === 1) ws.send(payload);
      }
    }
  }

  private sendSpectatorState(room: InternalRoom, spectatorId: string) {
    const spMap = this.spectatorSockets.get(room.code);
    if (!spMap) return;
    const sockets = spMap.get(spectatorId);
    if (!sockets) return;
    const view = this.getSpectatorView(room, spectatorId);
    if (!view) return;
    const payload = JSON.stringify({ type: 'spectator:state', payload: view });
    for (const ws of sockets) {
      if (ws.readyState === 1) ws.send(payload);
    }
  }

  private broadcastRoomState(room: InternalRoom) {
    this.sendHostViewToAll(room);

    const pMap = this.playerSockets.get(room.code);
    if (pMap) {
      for (const [playerId, sockets] of pMap.entries()) {
        const view = this.getPlayerView(room, playerId);
        if (!view) continue;
        const payload = JSON.stringify({ type: 'player:state', payload: view });
        for (const ws of sockets) {
          if (ws.readyState === 1) ws.send(payload);
        }
      }
    }

    const spMap = this.spectatorSockets.get(room.code);
    if (spMap) {
      for (const [spectatorId, sockets] of spMap.entries()) {
        const view = this.getSpectatorView(room, spectatorId);
        if (!view) continue;
        const payload = JSON.stringify({ type: 'spectator:state', payload: view });
        for (const ws of sockets) {
          if (ws.readyState === 1) ws.send(payload);
        }
      }
    }
  }
}
