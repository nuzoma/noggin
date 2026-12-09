export type RoomStatus = 'setup' | 'lobby' | 'question' | 'reveal' | 'finished';

export type QuestionScoring = 'correct' | 'majority';

export type PlayMode = 'individual' | 'team';

export type TeamId = 'A' | 'B';

export type ParticipantRole = 'player' | 'spectator';

export interface Question {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  timeLimitSec: number;
  scoring: QuestionScoring;
}

export interface QuestionInput {
  prompt: string;
  options: string[];
  correctIndex: number;
  timeLimitSec?: number;
  scoring?: QuestionScoring;
}

export interface PlayerPublic {
  id: string;
  name: string;
  score: number;
  connected: boolean;
  lastPoints: number;
  lastCorrect: boolean | null;
  team: TeamId | null;
  readyForRound: boolean;
}

export interface SpectatorPublic {
  id: string;
  name: string;
  backingPlayerId: string | null;
  connected: boolean;
}

export interface CheerEvent {
  id: string;
  spectatorId: string;
  spectatorName: string;
  playerId: string;
  playerName: string;
  createdAt: number;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  score: number;
  rank: number;
  lastPoints: number;
  lastCorrect: boolean | null;
  team: TeamId | null;
}

export interface TeamScoreEntry {
  team: TeamId;
  name: string;
  playerCount: number;
  total: number;
  average: number;
}

export interface HostRoomView {
  code: string;
  hostToken: string;
  title: string;
  roundNumber: number;
  status: RoomStatus;
  playMode: PlayMode;
  teamAName: string | null;
  teamBName: string | null;
  lobbyClosesAt: number | null;
  lobbyTimerDurationSec: number | null;
  lobbyEntryLocked: boolean;
  questions: Question[];
  currentQuestionIndex: number;
  questionStartedAt: number | null;
  serverNow: number;
  isPaused: boolean;
  pausedRemainingMs: number | null;
  players: PlayerPublic[];
  spectatorCount: number;
  answeredPlayerIds: string[];
  answerDistribution: number[];
  currentWinningIndices: number[];
  leaderboard: LeaderboardEntry[];
  teamScores: TeamScoreEntry[];
  createdAt: number;
  expiresAt: number;
}

export interface ScreenRoomView {
  code: string;
  title: string;
  roundNumber: number;
  status: RoomStatus;
  playMode: PlayMode;
  teamAName: string | null;
  teamBName: string | null;
  lobbyClosesAt: number | null;
  lobbyTimerDurationSec: number | null;
  lobbyEntryLocked: boolean;
  totalQuestions: number;
  currentQuestionIndex: number;
  currentQuestion: {
    id: string;
    prompt: string;
    options: string[];
    timeLimitSec: number;
    scoring: QuestionScoring;
    correctIndex?: number;
    winningIndices?: number[];
  } | null;
  questionStartedAt: number | null;
  serverNow: number;
  isPaused: boolean;
  pausedRemainingMs: number | null;
  players: { id: string; name: string; score: number; connected: boolean; team: TeamId | null }[];
  spectatorCount: number;
  answeredCount: number;
  answerDistribution: number[];
  leaderboard: LeaderboardEntry[];
  teamScores: TeamScoreEntry[];
}

export interface PlayerQuestionPublic {
  id: string;
  prompt: string;
  options: string[];
  timeLimitSec: number;
  scoring: QuestionScoring;
  correctIndex?: number;
  winningIndices?: number[];
}

export interface PlayerAnswerPublic {
  choiceIndex: number;
  isCorrect: boolean | null;
  points: number;
  speedBonus: number;
  isFastest: boolean;
}

export type QuestionOutcome = 'correct' | 'wrong' | 'skipped';

export interface PlayerRoundSummary {
  questionsPlayed: number;
  correctCount: number;
  bestStreak: number;
  fastestCount: number;
  outcomes: QuestionOutcome[];
}

export interface PlayerRoomView {
  code: string;
  title: string;
  roundNumber: number;
  status: RoomStatus;
  playMode: PlayMode;
  teamAName: string | null;
  teamBName: string | null;
  lobbyClosesAt: number | null;
  lobbyTimerDurationSec: number | null;
  lobbyEntryLocked: boolean;
  me: PlayerPublic & { rank: number | null };
  currentQuestionIndex: number;
  currentQuestion: PlayerQuestionPublic | null;
  questionStartedAt: number | null;
  serverNow: number;
  isPaused: boolean;
  pausedRemainingMs: number | null;
  myAnswer: PlayerAnswerPublic | null;
  playersCount: number;
  spectatorCount: number;
  answeredCount: number;
  players: { id: string; name: string; score: number; connected: boolean; team: TeamId | null }[];
  topLeaderboard: LeaderboardEntry[];
  fullLeaderboard: LeaderboardEntry[];
  teamScores: TeamScoreEntry[];
  mySummary: PlayerRoundSummary | null;
}

export interface SpectatorRoomView {
  code: string;
  title: string;
  roundNumber: number;
  status: RoomStatus;
  playMode: PlayMode;
  teamAName: string | null;
  teamBName: string | null;
  lobbyClosesAt: number | null;
  lobbyTimerDurationSec: number | null;
  totalQuestions: number;
  currentQuestionIndex: number;
  currentQuestion: PlayerQuestionPublic | null;
  questionStartedAt: number | null;
  serverNow: number;
  isPaused: boolean;
  pausedRemainingMs: number | null;
  me: {
    id: string;
    name: string;
    backingPlayerId: string | null;
  };
  players: { id: string; name: string; score: number; connected: boolean; team: TeamId | null }[];
  spectatorCount: number;
  answeredCount: number;
  answerDistribution: number[];
  leaderboard: LeaderboardEntry[];
  teamScores: TeamScoreEntry[];
}

export type WSServerMessage =
  | { type: 'host:created'; payload: { code: string; hostToken: string } }
  | { type: 'host:state'; payload: HostRoomView }
  | { type: 'screen:state'; payload: ScreenRoomView }
  | { type: 'player:state'; payload: PlayerRoomView }
  | { type: 'spectator:state'; payload: SpectatorRoomView }
  | { type: 'cheer:burst'; payload: CheerEvent }
  | { type: 'error'; message: string }
  | { type: 'kicked'; message: string }
  | { type: 'room:closed'; message: string }
  | { type: 'pong' };

export type WSClientMessage =
  | { type: 'host:create_room' }
  | { type: 'auth:host'; hostToken: string }
  | { type: 'auth:screen'; code: string }
  | { type: 'auth:player'; code: string; playerId: string }
  | { type: 'auth:spectator'; code: string; spectatorId: string }
  | { type: 'host:set_title'; title: string }
  | {
      type: 'host:set_play_mode';
      playMode: PlayMode;
      teamAName?: string | null;
      teamBName?: string | null;
    }
  | { type: 'host:set_questions'; questions: QuestionInput[] }
  | { type: 'host:open_lobby' }
  | { type: 'host:set_lobby_timer'; durationSec: number | null }
  | { type: 'host:extend_lobby_timer'; addSec: number }
  | { type: 'host:edit_questions' }
  | { type: 'host:start_game' }
  | { type: 'host:reveal_now' }
  | { type: 'host:skip_question' }
  | { type: 'host:next_question' }
  | { type: 'host:end_game' }
  | { type: 'host:play_again' }
  | { type: 'host:kick_player'; playerId: string }
  | { type: 'host:swap_player_team'; playerId: string }
  | { type: 'host:cancel_room' }
  | { type: 'player:set_team'; team: TeamId }
  | { type: 'player:confirm_round'; team?: TeamId }
  | { type: 'player:leave' }
  | { type: 'player:submit_answer'; questionIndex: number; choiceIndex: number }
  | { type: 'spectator:set_backing'; playerId: string | null }
  | { type: 'spectator:cheer' }
  | { type: 'spectator:leave' }
  | { type: 'ping' };
