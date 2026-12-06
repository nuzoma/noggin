import type {
  LeaderboardEntry,
  PlayMode,
  PlayerRoundSummary,
  TeamId,
  TeamScoreEntry,
} from '../shared/types';

export type ShareCardFormat = 'card' | 'story';
export type ShareCardTheme = 'light' | 'dark';

export interface PlayerSharePayload {
  kind: 'player';
  roundTitle: string;
  roundNumber: number;
  roomCode: string;
  playMode: PlayMode;
  playerId: string;
  playerName: string;
  score: number;
  rank: number;
  totalPlayers: number;
  myTeam: TeamId | null;
  leaderboard: LeaderboardEntry[];
  teamScores: TeamScoreEntry[];
  summary: PlayerRoundSummary | null;
}

export interface HostSharePayload {
  kind: 'host';
  roundTitle: string;
  roundNumber: number;
  roomCode: string;
  playMode: PlayMode;
  questionsPlayed: number;
  leaderboard: LeaderboardEntry[];
  teamScores: TeamScoreEntry[];
}

export type SharePayload = PlayerSharePayload | HostSharePayload;

export function formatOrdinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

function formatScore(n: number): string {
  return n.toLocaleString('en-US');
}

function formatShortDate(): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
    }).format(new Date());
  } catch {
    return '';
  }
}

export function getShareFilename(payload: SharePayload, format: ShareCardFormat): string {
  const base =
    payload.kind === 'player'
      ? `${payload.playerName}-${formatOrdinal(payload.rank)}`
      : `${payload.roundTitle || 'results'}-round-${payload.roundNumber}`;
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return `noggin-${slug || 'win'}${format === 'story' ? '-story' : ''}.png`;
}

function getBragCopy(payload: PlayerSharePayload): {
  kicker: string;
  tagline: string;
  isWin: boolean;
  heroTitle: string;
  heroSub: string;
  leadMargin: number;
  teamAccent: TeamId | null;
} {
  if (payload.playMode === 'team' && payload.teamScores.length >= 2) {
    const [leader, trailer] = payload.teamScores;
    const isTie = leader.average === trailer.average;
    const myTeamEntry = payload.teamScores.find((t) => t.team === payload.myTeam) ?? null;

    if (isTie) {
      return {
        kicker: 'DEAD EVEN',
        tagline: 'Nobody saw that coming.',
        isWin: true,
        heroTitle: myTeamEntry ? myTeamEntry.name : payload.playerName,
        heroSub: `Tied ${formatScore(leader.average)} avg · ${payload.playerName} (${formatOrdinal(payload.rank)})`,
        leadMargin: 0,
        teamAccent: payload.myTeam,
      };
    }

    if (payload.myTeam === leader.team) {
      const margin = leader.average - trailer.average;
      return {
        kicker: 'WINNING TEAM',
        tagline: `Beat ${trailer.name} by ${formatScore(margin)} avg`,
        isWin: true,
        heroTitle: leader.name,
        heroSub: `${payload.playerName} · ${formatOrdinal(payload.rank)} overall`,
        leadMargin: margin,
        teamAccent: leader.team,
      };
    }

    return {
      kicker: myTeamEntry ? myTeamEntry.name.toUpperCase() : 'FINAL SCORE',
      tagline:
        payload.rank === 1
          ? 'Top scorer on the board anyway'
          : payload.rank <= 3
            ? 'Still made the podium'
            : 'Run it back next round',
      isWin: payload.rank === 1,
      heroTitle: payload.playerName,
      heroSub: `${formatOrdinal(payload.rank)} of ${payload.totalPlayers} · ${leader.name} won`,
      leadMargin: 0,
      teamAccent: payload.myTeam,
    };
  }

  const second = payload.leaderboard.find((e) => e.id !== payload.playerId && e.rank >= 1);
  const leadMargin =
    payload.rank === 1 && second ? Math.max(0, payload.score - second.score) : 0;

  if (payload.rank === 1) {
    const tiedFirst = payload.leaderboard.filter((e) => e.rank === 1).length > 1;
    return {
      kicker: tiedFirst ? 'CO-CHAMPION' : 'CHAMPION',
      tagline: tiedFirst
        ? 'Shared the crown at the top'
        : payload.totalPlayers <= 1
          ? 'Solo victory secured'
          : leadMargin > 0
            ? `Ahead by ${formatScore(leadMargin)} pts · talk to me nicely`
            : 'Took the crown',
      isWin: true,
      heroTitle: payload.playerName,
      heroSub: `1st of ${payload.totalPlayers}`,
      leadMargin,
      teamAccent: null,
    };
  }

  if (payload.rank === 2) {
    const leader = payload.leaderboard[0];
    const gap = leader ? Math.max(0, leader.score - payload.score) : 0;
    return {
      kicker: 'RUNNER-UP',
      tagline: gap > 0 ? `${formatScore(gap)} pts off first` : 'Right on the heels',
      isWin: false,
      heroTitle: payload.playerName,
      heroSub: `2nd of ${payload.totalPlayers}`,
      leadMargin: 0,
      teamAccent: null,
    };
  }

  if (payload.rank === 3) {
    return {
      kicker: 'PODIUM',
      tagline: 'Top three locked in',
      isWin: false,
      heroTitle: payload.playerName,
      heroSub: `3rd of ${payload.totalPlayers}`,
      leadMargin: 0,
      teamAccent: null,
    };
  }

  return {
    kicker: `${formatOrdinal(payload.rank).toUpperCase()} PLACE`,
    tagline: 'Next round is mine',
    isWin: false,
    heroTitle: payload.playerName,
    heroSub: `${formatOrdinal(payload.rank)} of ${payload.totalPlayers}`,
    leadMargin: 0,
    teamAccent: null,
  };
}

/**
 * Generates a compact, spoiler-free, WhatsApp/iMessage-ready text recap.
 */
export function buildShareText(payload: SharePayload): string {
  const title = payload.roundTitle.trim() || 'Noggin Round';

  if (payload.kind === 'player') {
    const lines: string[] = [];
    const brag = getBragCopy(payload);
    const crown = payload.rank === 1 || (payload.playMode === 'team' && brag.isWin) ? '🏆' : '🎯';

    if (payload.playMode === 'team' && payload.teamScores.length >= 2) {
      const [leader, trailer] = payload.teamScores;
      if (leader.average === trailer.average) {
        lines.push(`🤝 Dead even on noggin! (${title})`);
        lines.push(`${leader.name} & ${trailer.name} tied at ${formatScore(leader.average)} avg`);
      } else if (payload.myTeam === leader.team) {
        lines.push(`🏆 ${leader.name} won on noggin! (${title})`);
        lines.push(
          `${formatScore(leader.average)} avg vs ${trailer.name} ${formatScore(trailer.average)} avg`,
        );
      } else {
        lines.push(`${crown} ${payload.playerName} played on noggin (${title})`);
        lines.push(
          `${leader.name} won ${formatScore(leader.average)}–${formatScore(trailer.average)} avg`,
        );
      }
      lines.push(
        `${payload.playerName}: ${formatOrdinal(payload.rank)} of ${payload.totalPlayers} · ${formatScore(payload.score)} pts`,
      );
    } else {
      const second = payload.leaderboard.find((e) => e.id !== payload.playerId);
      const margin =
        payload.rank === 1 && second && payload.score > second.score
          ? ` (+${formatScore(payload.score - second.score)} ahead)`
          : '';
      lines.push(
        `${crown} ${formatOrdinal(payload.rank)} of ${payload.totalPlayers} on noggin!`,
      );
      lines.push(`${title} · ${formatScore(payload.score)} pts${margin}`);
    }

    if (payload.summary && payload.summary.questionsPlayed > 0) {
      const statParts: string[] = [
        `${payload.summary.correctCount}/${payload.summary.questionsPlayed} right`,
      ];
      if (payload.summary.bestStreak >= 2) {
        statParts.push(`🔥 ${payload.summary.bestStreak} streak`);
      }
      if (payload.summary.fastestCount >= 1) {
        statParts.push(`⚡ ${payload.summary.fastestCount}× fastest`);
      }
      lines.push(statParts.join(' · '));

      if (payload.summary.outcomes.length > 0) {
        const glyphs = payload.summary.outcomes.map((o) =>
          o === 'correct' ? '🟩' : o === 'wrong' ? '🟥' : '⬜',
        );
        const rowSize = glyphs.length <= 12 ? glyphs.length : 10;
        const rows: string[] = [];
        for (let i = 0; i < glyphs.length; i += rowSize) {
          rows.push(glyphs.slice(i, i + rowSize).join(''));
        }
        lines.push('');
        lines.push(...rows);
      }
    }

    const top3 = payload.leaderboard.slice(0, 3);
    if (top3.length > 1) {
      lines.push('');
      top3.forEach((entry) => {
        const marker = entry.id === payload.playerId ? ' ←' : '';
        lines.push(`${entry.rank}. ${entry.name} — ${formatScore(entry.score)}${marker}`);
      });
    }

    return lines.join('\n');
  }

  const lines: string[] = [];
  lines.push(`🏆 ${title} — Final Results (noggin)`);

  if (payload.playMode === 'team' && payload.teamScores.length >= 2) {
    const [leader, trailer] = payload.teamScores;
    if (leader.average === trailer.average) {
      lines.push(
        `Dead even! ${leader.name} & ${trailer.name} both on ${formatScore(leader.average)} avg`,
      );
    } else {
      lines.push(
        `${leader.name} take it — ${formatScore(leader.average)} avg vs ${trailer.name} ${formatScore(trailer.average)} avg`,
      );
    }
    lines.push('');
    lines.push('Top scorers:');
  } else {
    lines.push(`${payload.leaderboard.length} players · ${payload.questionsPlayed} questions`);
    lines.push('');
  }

  const medals = ['🥇', '🥈', '🥉'];
  payload.leaderboard.slice(0, 5).forEach((entry, idx) => {
    const prefix = idx < 3 && entry.rank <= 3 ? medals[entry.rank - 1] : `${entry.rank}.`;
    lines.push(`${prefix} ${entry.name} — ${formatScore(entry.score)} pts`);
  });

  if (payload.leaderboard.length > 5) {
    lines.push(`+${payload.leaderboard.length - 5} more players`);
  }

  return lines.join('\n');
}

interface CardPalette {
  outerBg: string;
  cardBg: string;
  surfaceTint: string;
  hairline: string;
  cardBorder: string;
  cardShadow: string;
  text: string;
  muted: string;
  faint: string;
  accent: string;
  accentSoft: string;
  accentInk: string;
  gold: string;
  success: string;
  danger: string;
  teamA: string;
  teamASoft: string;
  teamB: string;
  teamBSoft: string;
  grainColor: string;
}

function getCardPalette(theme: ShareCardTheme): CardPalette {
  if (theme === 'dark') {
    return {
      outerBg: '#0D0B09',
      cardBg: '#161310',
      surfaceTint: 'rgba(245, 241, 234, 0.035)',
      hairline: 'rgba(245, 241, 234, 0.09)',
      cardBorder: 'rgba(245, 241, 234, 0.13)',
      cardShadow: 'rgba(0, 0, 0, 0.5)',
      text: '#F6F2EB',
      muted: '#A69E94',
      faint: '#6F675E',
      accent: '#5B8DEF',
      accentSoft: 'rgba(91, 141, 239, 0.14)',
      accentInk: '#8DB3F7',
      gold: '#E5B94C',
      success: '#34C48A',
      danger: '#E86A6A',
      teamA: '#E07A4E',
      teamASoft: 'rgba(224, 122, 78, 0.14)',
      teamB: '#6B8AB8',
      teamBSoft: 'rgba(107, 138, 184, 0.15)',
      grainColor: 'rgba(255, 250, 240, 0.028)',
    };
  }
  return {
    outerBg: '#F1ECE4',
    cardBg: '#FCFBF8',
    surfaceTint: 'rgba(26, 23, 19, 0.026)',
    hairline: '#E8E2D9',
    cardBorder: '#DED7CC',
    cardShadow: 'rgba(26, 23, 19, 0.09)',
    text: '#191612',
    muted: '#696056',
    faint: '#9C9286',
    accent: '#2563EB',
    accentSoft: '#EBF2FF',
    accentInk: '#1D4ED8',
    gold: '#C48A0A',
    success: '#1F9D6B',
    danger: '#C94040',
    teamA: '#C2562E',
    teamASoft: '#FAEDE7',
    teamB: '#3D5A80',
    teamBSoft: '#E9EFF5',
    grainColor: 'rgba(26, 23, 19, 0.022)',
  };
}

const DISPLAY_FONT = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const BODY_FONT = '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

function drawFittedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  maxSize: number,
  minSize: number,
  weight = 700,
) {
  let size = maxSize;
  ctx.font = `${weight} ${size}px ${DISPLAY_FONT}`;
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size -= 1;
    ctx.font = `${weight} ${size}px ${DISPLAY_FONT}`;
  }
  ctx.fillText(fitText(ctx, text, maxWidth), x, y);
}

/** Deterministic subtle paper grain so the card looks printed & tactile */
function drawFineGrain(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
) {
  ctx.save();
  ctx.fillStyle = color;
  let seed = 1337;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const count = Math.min(2600, Math.round((w * h) / 360));
  for (let i = 0; i < count; i += 1) {
    const gx = x + rand() * w;
    const gy = y + rand() * h;
    ctx.fillRect(gx, gy, 1.4, 1.4);
  }
  ctx.restore();
}

/** Minimal geometric single-stroke crown icon for winners */
function drawMiniCrown(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  color: string,
  size = 18,
) {
  ctx.save();
  ctx.translate(cx, cy);
  const s = size / 20;
  ctx.scale(s, s);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-8.5, 5);
  ctx.lineTo(-10, -4.5);
  ctx.lineTo(-4.2, 0.5);
  ctx.lineTo(0, -6.5);
  ctx.lineTo(4.2, 0.5);
  ctx.lineTo(10, -4.5);
  ctx.lineTo(8.5, 5);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-7.5, 8);
  ctx.lineTo(7.5, 8);
  ctx.stroke();
  ctx.restore();
}

/** Refined small Noggin bowl mark */
function drawBrandMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  ink: string,
  accent: string,
  accentSoft: string,
) {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 40;
  ctx.scale(s, s);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(16, 10);
  ctx.bezierCurveTo(15, 5, 20.5, 3.5, 22, 7.5);
  ctx.bezierCurveTo(23.5, 10, 27, 5, 28.5, 9);
  ctx.stroke();

  ctx.fillStyle = accentSoft;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(5, 17);
  ctx.lineTo(35, 17);
  ctx.arc(20, 17, 15, 0, Math.PI, false);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(14.5, 22.8, 1.55, 0, Math.PI * 2);
  ctx.arc(25.5, 22.8, 1.55, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(20, 25.2, 3.2, 0.18 * Math.PI, 0.82 * Math.PI, false);
  ctx.stroke();

  ctx.restore();
}

/** Draws a crisp hairline divider */
function drawRule(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  color: string,
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1, Math.round(y) + 0.5);
  ctx.lineTo(x2, Math.round(y) + 0.5);
  ctx.stroke();
  ctx.restore();
}

/** Draws a floating editorial cardstock panel with whisper glow and top accent filament */
function beginCardSheet(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  cardX: number,
  cardY: number,
  cardW: number,
  cardH: number,
  radius: number,
  palette: CardPalette,
  accent: string,
  theme: ShareCardTheme,
  isStory: boolean,
) {
  // Outer canvas backdrop
  ctx.fillStyle = palette.outerBg;
  ctx.fillRect(0, 0, W, H);

  // Ambient soft radial wash behind card
  const aura = ctx.createRadialGradient(
    W * 0.5,
    isStory ? H * 0.34 : H * 0.15,
    20,
    W * 0.5,
    H * 0.45,
    W * 0.88,
  );
  aura.addColorStop(0, theme === 'dark' ? `${accent}24` : `${accent}14`);
  aura.addColorStop(1, `${accent}00`);
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, W, H);

  if (isStory) {
    // Whisper dot lattice on story margin only
    ctx.save();
    ctx.fillStyle = palette.hairline;
    const step = 30;
    for (let gx = step; gx < W; gx += step) {
      for (let gy = step; gy < H; gy += step) {
        ctx.beginPath();
        ctx.arc(gx, gy, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Soft diffused drop shadow lifting the cardstock off the backdrop
  ctx.save();
  ctx.shadowColor = palette.cardShadow;
  ctx.shadowBlur = isStory ? 54 : 34;
  ctx.shadowOffsetY = isStory ? 22 : 12;
  ctx.fillStyle = palette.cardBg;
  roundRect(ctx, cardX, cardY, cardW, cardH, radius);
  ctx.fill();
  ctx.restore();

  // Clip interior of cardstock
  ctx.save();
  roundRect(ctx, cardX, cardY, cardW, cardH, radius);
  ctx.clip();

  // Base cardstock fill
  ctx.fillStyle = palette.cardBg;
  ctx.fillRect(cardX, cardY, cardW, cardH);

  // Subtle internal top glow
  const innerGlow = ctx.createRadialGradient(
    cardX + cardW * 0.5,
    cardY - 40,
    10,
    cardX + cardW * 0.5,
    cardY + 120,
    cardW * 0.72,
  );
  innerGlow.addColorStop(0, theme === 'dark' ? `${accent}1A` : `${accent}0E`);
  innerGlow.addColorStop(1, `${accent}00`);
  ctx.fillStyle = innerGlow;
  ctx.fillRect(cardX, cardY, cardW, cardH * 0.55);

  // Delicate paper stipple grain
  drawFineGrain(ctx, cardX, cardY, cardW, cardH, palette.grainColor);

  // Razor-thin top accent filament (4px)
  ctx.fillStyle = accent;
  ctx.fillRect(cardX, cardY, cardW, 5);
}

function endCardSheet(
  ctx: CanvasRenderingContext2D,
  cardX: number,
  cardY: number,
  cardW: number,
  cardH: number,
  radius: number,
  palette: CardPalette,
) {
  ctx.restore(); // end clip

  // Crisp 1.5px outer hairline rim
  ctx.save();
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 1.5;
  roundRect(ctx, cardX + 0.75, cardY + 0.75, cardW - 1.5, cardH - 1.5, radius);
  ctx.stroke();
  ctx.restore();
}

/** Fine rounded micro-pips for the spoiler-free answer trail */
function drawAnswerPips(
  ctx: CanvasRenderingContext2D,
  outcomes: ('correct' | 'wrong' | 'skipped')[],
  centerX: number,
  startY: number,
  maxWidth: number,
  palette: CardPalette,
): number {
  if (outcomes.length === 0) return 0;
  const total = outcomes.length;
  const cols = total <= 10 ? total : total <= 20 ? 10 : total <= 30 ? 15 : 20;
  const rows = Math.ceil(total / cols);
  const gap = total <= 20 ? 7 : 5;
  const idealPip = total <= 10 ? 18 : total <= 20 ? 15 : 12;
  const pip = Math.min(idealPip, Math.floor((maxWidth - gap * (cols - 1)) / cols));
  const rad = Math.max(3, Math.round(pip * 0.34));

  let idx = 0;
  for (let r = 0; r < rows; r += 1) {
    const countInRow = Math.min(cols, total - idx);
    const rowW = countInRow * pip + (countInRow - 1) * gap;
    const rx = centerX - rowW / 2;
    const ry = startY + r * (pip + gap);

    for (let c = 0; c < countInRow; c += 1) {
      const o = outcomes[idx++];
      const px = rx + c * (pip + gap);
      if (o === 'skipped') {
        ctx.fillStyle = palette.surfaceTint;
        roundRect(ctx, px, ry, pip, pip, rad);
        ctx.fill();
        ctx.strokeStyle = palette.hairline;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else {
        ctx.fillStyle = o === 'correct' ? palette.success : palette.danger;
        roundRect(ctx, px, ry, pip, pip, rad);
        ctx.fill();
      }
    }
  }
  return rows * pip + (rows - 1) * gap;
}

/** Renders the shared player cardstock inside `[cardX, cardY, cardW, cardH]` */
function drawPlayerCardContent(
  ctx: CanvasRenderingContext2D,
  cardX: number,
  cardY: number,
  cardW: number,
  cardH: number,
  payload: PlayerSharePayload,
  palette: CardPalette,
  accent: string,
  accentSoft: string,
  brag: ReturnType<typeof getBragCopy>,
) {
  const padX = 38;
  const left = cardX + padX;
  const right = cardX + cardW - padX;
  const innerW = cardW - padX * 2;
  const cx = cardX + cardW / 2;

  // 1. Top subtle brand bar
  const headerY = cardY + 26;
  drawBrandMark(ctx, left, headerY, 24, palette.text, accent, accentSoft);

  ctx.save();
  ctx.font = `700 18px ${DISPLAY_FONT}`;
  ctx.fillStyle = palette.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('noggin', left + 31, headerY + 13);

  const metaRight = [
    payload.roundTitle.trim() || 'Noggin Round',
    formatShortDate(),
  ]
    .filter(Boolean)
    .join(' · ');
  ctx.font = `500 12px ${BODY_FONT}`;
  ctx.fillStyle = palette.faint;
  ctx.textAlign = 'right';
  ctx.fillText(fitText(ctx, metaRight, innerW - 120), right, headerY + 13);
  ctx.restore();

  drawRule(ctx, left, right, headerY + 38, palette.hairline);

  // 2. Hero Victory Section
  let y = cardY + 100;

  // Whisper-tracked kicker pill with subtle soft tint
  ctx.save();
  ctx.font = `700 11px ${MONO_FONT}`;
  const spacedKicker = brag.kicker.split('').join('\u200A');
  const tw = ctx.measureText(spacedKicker).width;
  const hasCrown = brag.isWin;
  const pillW = tw + (hasCrown ? 44 : 28);
  const pillH = 26;
  ctx.fillStyle = accentSoft;
  roundRect(ctx, cx - pillW / 2, y - pillH / 2, pillW, pillH, 999);
  ctx.fill();

  if (hasCrown) {
    drawMiniCrown(ctx, cx - pillW / 2 + 18, y, accent, 11);
  }
  ctx.fillStyle = accent;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(spacedKicker, hasCrown ? cx + 8 : cx, y + 0.5);
  ctx.restore();

  // Player / Winning Team Name
  y = cardY + 148;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.text;
  drawFittedText(ctx, brag.heroTitle, cx, y, innerW - 12, 42, 24, 800);

  // Rank subline
  y = cardY + 180;
  ctx.font = `500 14.5px ${BODY_FONT}`;
  ctx.fillStyle = palette.muted;
  ctx.fillText(fitText(ctx, brag.heroSub, innerW), cx, y);

  // Sculpted Hero Score (crisp tabular number + quiet unit suffix)
  y = cardY + 236;
  const isTeamAvgHero =
    payload.playMode === 'team' && brag.isWin && payload.teamScores.length >= 2;
  const numStr = formatScore(
    isTeamAvgHero ? payload.teamScores[0].average : payload.score,
  );
  const unitStr = isTeamAvgHero ? 'avg' : 'pts';

  ctx.font = `700 58px ${MONO_FONT}`;
  const numW = ctx.measureText(numStr).width;
  ctx.font = `500 18px ${BODY_FONT}`;
  const unitW = ctx.measureText(unitStr).width;
  const totalScoreW = numW + 8 + unitW;
  const scoreStartX = cx - totalScoreW / 2;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const baselineY = y + 19;
  ctx.font = `700 58px ${MONO_FONT}`;
  ctx.fillStyle = accent;
  ctx.fillText(numStr, scoreStartX, baselineY);

  ctx.font = `500 18px ${BODY_FONT}`;
  ctx.fillStyle = palette.faint;
  ctx.fillText(unitStr, scoreStartX + numW + 8, baselineY - 3);

  // Tagline
  y = cardY + 279;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `500 13.5px ${BODY_FONT}`;
  ctx.fillStyle = palette.muted;
  ctx.fillText(fitText(ctx, brag.tagline, innerW), cx, y);
  ctx.restore();

  // 3. Single Unified Hairline-Divided Stat Strip
  const summary = payload.summary;
  const stats: { label: string; value: string }[] = [];
  if (summary && summary.questionsPlayed > 0) {
    const pct = Math.round((summary.correctCount / summary.questionsPlayed) * 100);
    stats.push({ label: 'RIGHT', value: `${summary.correctCount}/${summary.questionsPlayed}` });
    stats.push({ label: 'ACCURACY', value: `${pct}%` });
    stats.push({
      label: summary.fastestCount > 0 ? 'FASTEST' : 'STREAK',
      value: summary.fastestCount > 0 ? `${summary.fastestCount}×` : `${summary.bestStreak}`,
    });
  } else {
    stats.push({ label: 'RANK', value: formatOrdinal(payload.rank) });
    stats.push({ label: 'PLAYERS', value: `${payload.totalPlayers}` });
    stats.push({ label: 'ROUND', value: `#${payload.roundNumber}` });
  }

  const stripY = cardY + 312;
  const stripH = 62;
  drawRule(ctx, left, right, stripY, palette.hairline);
  const colW = innerW / stats.length;
  stats.forEach((st, idx) => {
    const colCx = left + colW * (idx + 0.5);
    if (idx > 0) {
      const vx = left + colW * idx;
      ctx.save();
      ctx.strokeStyle = palette.hairline;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(vx) + 0.5, stripY + 14);
      ctx.lineTo(Math.round(vx) + 0.5, stripY + stripH - 14);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 19.5px ${MONO_FONT}`;
    ctx.fillStyle = palette.text;
    ctx.fillText(st.value, colCx, stripY + 24);

    ctx.font = `600 9.5px ${MONO_FONT}`;
    ctx.fillStyle = palette.faint;
    ctx.fillText(st.label, colCx, stripY + 45);
    ctx.restore();
  });
  drawRule(ctx, left, right, stripY + stripH, palette.hairline);

  // 4. Compute Top-3 Standings anchor first so answer pips optically center between strip & table
  const footerY = cardY + cardH - 30;
  const top3 = payload.leaderboard.slice(0, 3);
  const showTable = top3.length > 1;
  const rowH = 34;
  const tableH = showTable ? top3.length * rowH : 0;
  const tableY = showTable ? footerY - 22 - tableH : footerY - 22;

  // 5. Delicate Spoiler-Free Answer Trail (optically centered in slot)
  if (summary && summary.outcomes.length > 0) {
    const total = summary.outcomes.length;
    const cols = total <= 10 ? total : total <= 20 ? 10 : total <= 30 ? 15 : 20;
    const rows = Math.ceil(total / cols);
    const gap = total <= 20 ? 7 : 5;
    const idealPip = total <= 10 ? 18 : total <= 20 ? 15 : 12;
    const pip = Math.min(idealPip, Math.floor((innerW - 16 - gap * (cols - 1)) / cols));
    const estH = rows * pip + (rows - 1) * gap;
    const slotTop = stripY + stripH;
    const pipStartY = Math.round(slotTop + (tableY - slotTop - estH) / 2);
    drawAnswerPips(ctx, summary.outcomes, cx, pipStartY, innerW - 16, palette);
  }

  // 6. Compact Top-3 Standings
  if (showTable) {
    ctx.save();
    ctx.fillStyle = palette.surfaceTint;
    roundRect(ctx, left, tableY, innerW, tableH, 12);
    ctx.fill();
    ctx.strokeStyle = palette.hairline;
    ctx.lineWidth = 1;
    ctx.stroke();

    roundRect(ctx, left, tableY, innerW, tableH, 12);
    ctx.clip();

    top3.forEach((entry, idx) => {
      const ry = tableY + idx * rowH;
      const isMe = entry.id === payload.playerId;

      if (isMe) {
        ctx.fillStyle = accentSoft;
        ctx.fillRect(left, ry, innerW, rowH);
      }
      if (idx > 0) {
        drawRule(ctx, left + 12, right - 12, ry, palette.hairline);
      }

      ctx.textBaseline = 'middle';
      ctx.font = `600 12px ${MONO_FONT}`;
      ctx.fillStyle = entry.rank === 1 ? accent : palette.faint;
      ctx.textAlign = 'left';
      ctx.fillText(`${entry.rank}`, left + 15, ry + rowH / 2);

      ctx.font = `${isMe ? 700 : 500} 13.5px ${DISPLAY_FONT}`;
      ctx.fillStyle = palette.text;
      const label = isMe ? `${entry.name} · you` : entry.name;
      ctx.fillText(fitText(ctx, label, innerW - 140), left + 36, ry + rowH / 2);

      ctx.font = `600 12px ${MONO_FONT}`;
      ctx.fillStyle = isMe ? accent : palette.muted;
      ctx.textAlign = 'right';
      ctx.fillText(`${formatScore(entry.score)}`, right - 15, ry + rowH / 2);
    });
    ctx.restore();
  }

  // 7. Quiet editorial footer
  ctx.save();
  ctx.font = `500 11px ${BODY_FONT}`;
  ctx.fillStyle = palette.faint;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `Round ${payload.roundNumber} · a score nobody lets you forget`,
    cx,
    footerY + 4,
  );
  ctx.restore();
}

/** Renders the shared host podium cardstock inside `[cardX, cardY, cardW, cardH]` */
function drawHostCardContent(
  ctx: CanvasRenderingContext2D,
  cardX: number,
  cardY: number,
  cardW: number,
  cardH: number,
  payload: HostSharePayload,
  palette: CardPalette,
  accent: string,
  accentSoft: string,
) {
  const padX = 38;
  const left = cardX + padX;
  const right = cardX + cardW - padX;
  const innerW = cardW - padX * 2;
  const cx = cardX + cardW / 2;

  const isTeam = payload.playMode === 'team' && payload.teamScores.length >= 2;
  const teamLeader = isTeam ? payload.teamScores[0] : null;
  const teamTrailer = isTeam ? payload.teamScores[1] : null;
  const isTeamTie = Boolean(teamLeader && teamTrailer && teamLeader.average === teamTrailer.average);

  // 1. Header brand bar
  const headerY = cardY + 26;
  drawBrandMark(ctx, left, headerY, 24, palette.text, accent, accentSoft);

  ctx.save();
  ctx.font = `700 18px ${DISPLAY_FONT}`;
  ctx.fillStyle = palette.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('noggin', left + 31, headerY + 13);

  const metaRight = [`Round ${payload.roundNumber}`, formatShortDate()]
    .filter(Boolean)
    .join(' · ');
  ctx.font = `500 12px ${BODY_FONT}`;
  ctx.fillStyle = palette.faint;
  ctx.textAlign = 'right';
  ctx.fillText(metaRight, right, headerY + 13);
  ctx.restore();

  drawRule(ctx, left, right, headerY + 38, palette.hairline);

  // 2. Round Title Header
  let y = cardY + 96;
  ctx.save();
  ctx.font = `700 10.5px ${MONO_FONT}`;
  const kicker = 'FINAL STANDINGS'.split('').join('\u200A');
  const kw = ctx.measureText(kicker).width;
  ctx.fillStyle = accentSoft;
  roundRect(ctx, cx - (kw + 26) / 2, y - 12, kw + 26, 24, 999);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(kicker, cx, y + 0.5);

  y += 38;
  ctx.fillStyle = palette.text;
  drawFittedText(
    ctx,
    payload.roundTitle.trim() || 'Noggin Round',
    cx,
    y,
    innerW - 8,
    31,
    20,
    800,
  );

  y += 26;
  ctx.font = `500 13px ${BODY_FONT}`;
  ctx.fillStyle = palette.muted;
  ctx.fillText(
    `${payload.leaderboard.length} players · ${payload.questionsPlayed} questions`,
    cx,
    y,
  );
  ctx.restore();

  y += 26;

  // 3. Optional sleek team comparison strip
  if (isTeam && teamLeader && teamTrailer) {
    const tCardH = 88;
    const tGap = 12;
    const halfW = (innerW - tGap) / 2;

    [teamLeader, teamTrailer].forEach((team, idx) => {
      const tx = left + idx * (halfW + tGap);
      const won = !isTeamTie && idx === 0;
      const tColor = team.team === 'A' ? palette.teamA : palette.teamB;
      const tSoft = team.team === 'A' ? palette.teamASoft : palette.teamBSoft;

      ctx.fillStyle = won ? tSoft : palette.surfaceTint;
      ctx.strokeStyle = won ? tColor : palette.hairline;
      ctx.lineWidth = won ? 1.5 : 1;
      roundRect(ctx, tx, y, halfW, tCardH, 14);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 9.5px ${MONO_FONT}`;
      ctx.fillStyle = won ? tColor : palette.faint;
      ctx.fillText(
        isTeamTie ? 'TIED' : won ? 'WINNER' : 'RUNNER-UP',
        tx + halfW / 2,
        y + 20,
      );

      ctx.font = `700 17px ${DISPLAY_FONT}`;
      ctx.fillStyle = palette.text;
      ctx.fillText(fitText(ctx, team.name, halfW - 20), tx + halfW / 2, y + 43);

      ctx.font = `700 18px ${MONO_FONT}`;
      ctx.fillStyle = tColor;
      ctx.fillText(`${formatScore(team.average)} avg`, tx + halfW / 2, y + 67);
      ctx.restore();
    });

    y += tCardH + 20;
  }

  // 4. Sculpted Mini 3-Step Podium (fine hairlines, clean proportions)
  const first = payload.leaderboard[0];
  const second = payload.leaderboard[1];
  const third = payload.leaderboard[2];

  const pGap = 12;
  const colW = (innerW - pGap * 2) / 3;
  const maxBarH = isTeam ? 88 : 122;
  const labelSpace = 54;
  const podiumBaseY = y + labelSpace + maxBarH;

  const slots = [
    { entry: second, rank: '2', h: Math.round(maxBarH * 0.72), fill: palette.surfaceTint, stroke: palette.hairline, ink: palette.muted },
    { entry: first, rank: '1', h: maxBarH, fill: accentSoft, stroke: accent, ink: accent },
    { entry: third, rank: '3', h: Math.round(maxBarH * 0.54), fill: palette.surfaceTint, stroke: palette.hairline, ink: palette.faint },
  ];

  slots.forEach((slot, idx) => {
    const sx = left + idx * (colW + pGap);
    const by = podiumBaseY - slot.h;

    if (slot.entry) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      if (slot.rank === '1') {
        drawMiniCrown(ctx, sx + colW / 2, by - 46, accent, 13);
      }
      ctx.font = `700 15px ${DISPLAY_FONT}`;
      ctx.fillStyle = palette.text;
      ctx.fillText(fitText(ctx, slot.entry.name, colW - 8), sx + colW / 2, by - 22);

      ctx.font = `600 11.5px ${MONO_FONT}`;
      ctx.fillStyle = palette.muted;
      ctx.fillText(`${formatScore(slot.entry.score)}`, sx + colW / 2, by - 7);
      ctx.restore();

      ctx.fillStyle = slot.fill;
      ctx.strokeStyle = slot.stroke;
      ctx.lineWidth = slot.rank === '1' ? 1.5 : 1;
      roundRect(ctx, sx, by, colW, slot.h, 14);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.font = `700 26px ${MONO_FONT}`;
      ctx.fillStyle = slot.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(slot.rank, sx + colW / 2, by + slot.h / 2);
      ctx.restore();
    } else {
      ctx.fillStyle = palette.surfaceTint;
      ctx.strokeStyle = palette.hairline;
      ctx.lineWidth = 1;
      roundRect(ctx, sx, by, colW, slot.h, 14);
      ctx.fill();
      ctx.stroke();
    }
  });

  // 5. Remaining runners-up rows
  const footerY = cardY + cardH - 30;
  const rest = payload.leaderboard.slice(3);
  const listStartY = podiumBaseY + 20;
  const availH = footerY - 20 - listStartY;
  const rowH = 34;
  const fitCount = Math.max(0, Math.floor(availH / rowH));
  const shown = rest.slice(0, fitCount);

  if (shown.length > 0) {
    const boxH = shown.length * rowH;
    ctx.save();
    ctx.fillStyle = palette.surfaceTint;
    roundRect(ctx, left, listStartY, innerW, boxH, 12);
    ctx.fill();
    ctx.strokeStyle = palette.hairline;
    ctx.lineWidth = 1;
    ctx.stroke();

    shown.forEach((entry, idx) => {
      const ry = listStartY + idx * rowH;
      if (idx > 0) {
        drawRule(ctx, left + 12, right - 12, ry, palette.hairline);
      }
      ctx.textBaseline = 'middle';
      ctx.font = `600 12px ${MONO_FONT}`;
      ctx.fillStyle = palette.faint;
      ctx.textAlign = 'left';
      ctx.fillText(`${entry.rank}`, left + 15, ry + rowH / 2);

      ctx.font = `500 13.5px ${DISPLAY_FONT}`;
      ctx.fillStyle = palette.text;
      ctx.fillText(fitText(ctx, entry.name, innerW - 120), left + 36, ry + rowH / 2);

      ctx.font = `600 12px ${MONO_FONT}`;
      ctx.fillStyle = palette.muted;
      ctx.textAlign = 'right';
      ctx.fillText(`${formatScore(entry.score)}`, right - 15, ry + rowH / 2);
    });
    ctx.restore();
  }

  // 6. Quiet editorial footer
  ctx.save();
  ctx.font = `500 11px ${BODY_FONT}`;
  ctx.fillStyle = palette.faint;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Official scoreboard · a score nobody lets you forget', cx, footerY + 4);
  ctx.restore();
}

/**
 * Renders the refined, compact victory/podium share card onto an offscreen HiDPI canvas
 * and returns a crisp PNG Blob + Data URL.
 */
export async function generateShareCardImage(
  payload: SharePayload,
  format: ShareCardFormat,
  theme: ShareCardTheme,
): Promise<{ blob: Blob; dataUrl: string }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback system fonts
    }
  }

  const isStory = format === 'story';
  // Sleek, smaller logical layout rendered at 2x DPR for razor-sharp text
  const scale = 2;
  const W = isStory ? 500 : 500;
  const H = isStory ? 888 : 636;

  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas for share card.');
  }
  ctx.scale(scale, scale);

  const palette = getCardPalette(theme);

  // Floating cardstock geometry inside the canvas
  const cardMarginX = isStory ? 28 : 20;
  const cardW = W - cardMarginX * 2;
  const cardH = 596;
  const cardX = cardMarginX;
  const cardY = Math.round((H - cardH) / 2);
  const cardRadius = 22;

  if (payload.kind === 'player') {
    const brag = getBragCopy(payload);
    const accent =
      brag.teamAccent === 'A'
        ? palette.teamA
        : brag.teamAccent === 'B'
          ? palette.teamB
          : palette.accent;
    const accentSoft =
      brag.teamAccent === 'A'
        ? palette.teamASoft
        : brag.teamAccent === 'B'
          ? palette.teamBSoft
          : palette.accentSoft;

    beginCardSheet(ctx, W, H, cardX, cardY, cardW, cardH, cardRadius, palette, accent, theme, isStory);
    drawPlayerCardContent(ctx, cardX, cardY, cardW, cardH, payload, palette, accent, accentSoft, brag);
    endCardSheet(ctx, cardX, cardY, cardW, cardH, cardRadius, palette);
  } else {
    const isTeam = payload.playMode === 'team' && payload.teamScores.length >= 2;
    const leader = isTeam ? payload.teamScores[0] : null;
    const trailer = isTeam ? payload.teamScores[1] : null;
    const isTie = Boolean(leader && trailer && leader.average === trailer.average);
    const accent =
      leader && !isTie
        ? leader.team === 'A'
          ? palette.teamA
          : palette.teamB
        : palette.accent;
    const accentSoft =
      leader && !isTie
        ? leader.team === 'A'
          ? palette.teamASoft
          : palette.teamBSoft
        : palette.accentSoft;

    beginCardSheet(ctx, W, H, cardX, cardY, cardW, cardH, cardRadius, palette, accent, theme, isStory);
    drawHostCardContent(ctx, cardX, cardY, cardW, cardH, payload, palette, accent, accentSoft);
    endCardSheet(ctx, cardX, cardY, cardW, cardH, cardRadius, palette);
  }

  if (isStory) {
    // Subtle story watermark below floating card
    ctx.save();
    ctx.font = `600 13px ${DISPLAY_FONT}`;
    ctx.fillStyle = palette.faint;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('played on noggin', W / 2, cardY + cardH + 28);
    ctx.restore();
  }

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Failed to export PNG image.'));
    }, 'image/png');
  });

  return { blob, dataUrl };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function canNativeShareFiles(): boolean {
  if (typeof navigator === 'undefined' || typeof File === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    const probe = new File([new Uint8Array([1])], 'probe.png', { type: 'image/png' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export async function nativeShareCard(
  blob: Blob,
  filename: string,
  text: string,
  title: string,
): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (!canNativeShareFiles()) return 'unsupported';
  const file = new File([blob], filename, { type: 'image/png' });
  try {
    await navigator.share({
      title,
      text,
      files: [file],
    });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}

export function canCopyImageToClipboard(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof ClipboardItem !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function'
  );
}

export async function copyImageBlobToClipboard(blob: Blob): Promise<boolean> {
  if (!canCopyImageToClipboard()) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

export async function copyShareTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}
