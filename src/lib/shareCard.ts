import type {
  LeaderboardEntry,
  PlayMode,
  PlayerRoundSummary,
  TeamId,
  TeamScoreEntry,
} from '../shared/types';

export type ShareCardFormat = 'square' | 'story';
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
      year: 'numeric',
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
  return `noggin-${slug || 'win'}-${format}.png`;
}

function getBragCopy(payload: PlayerSharePayload): {
  kicker: string;
  tagline: string;
  isWin: boolean;
  heroTitle: string;
  heroSub: string;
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
        heroSub: `Tied at ${formatScore(leader.average)} avg · ${payload.playerName} (${formatOrdinal(payload.rank)})`,
        teamAccent: payload.myTeam,
      };
    }

    const wonTeam = payload.myTeam === leader.team;
    if (wonTeam) {
      const margin = leader.average - trailer.average;
      return {
        kicker: 'WINNING TEAM',
        tagline: `Beat ${trailer.name} by ${formatScore(margin)} avg.`,
        isWin: true,
        heroTitle: leader.name,
        heroSub: `${payload.playerName} · ${formatOrdinal(payload.rank)} overall`,
        teamAccent: leader.team,
      };
    }

    return {
      kicker: myTeamEntry ? myTeamEntry.name.toUpperCase() : 'FINAL SCORE',
      tagline:
        payload.rank === 1
          ? 'Top scorer on the board anyway.'
          : payload.rank <= 3
            ? 'Still made the podium.'
            : 'Run it back next round.',
      isWin: payload.rank === 1,
      heroTitle: payload.playerName,
      heroSub: `${formatOrdinal(payload.rank)} of ${payload.totalPlayers} · ${leader.name} took the round`,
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
        ? 'Shared the crown at the top.'
        : payload.totalPlayers <= 1
          ? 'Solo victory secured.'
          : leadMargin > 0
            ? `Ahead by ${formatScore(leadMargin)} pts. Talk to me nicely.`
            : 'Took the crown.',
      isWin: true,
      heroTitle: payload.playerName,
      heroSub: `1st place out of ${payload.totalPlayers}`,
      teamAccent: null,
    };
  }

  if (payload.rank === 2) {
    const leader = payload.leaderboard[0];
    const gap = leader ? Math.max(0, leader.score - payload.score) : 0;
    return {
      kicker: '2ND PLACE',
      tagline: gap > 0 ? `Just ${formatScore(gap)} pts off the crown.` : 'Right on the heels.',
      isWin: false,
      heroTitle: payload.playerName,
      heroSub: `2nd place out of ${payload.totalPlayers}`,
      teamAccent: null,
    };
  }

  if (payload.rank === 3) {
    return {
      kicker: '3RD PLACE',
      tagline: 'Podium locked in.',
      isWin: false,
      heroTitle: payload.playerName,
      heroSub: `3rd place out of ${payload.totalPlayers}`,
      teamAccent: null,
    };
  }

  return {
    kicker: `${formatOrdinal(payload.rank).toUpperCase()} PLACE`,
    tagline: 'Next round is mine.',
    isWin: false,
    heroTitle: payload.playerName,
    heroSub: `${formatOrdinal(payload.rank)} out of ${payload.totalPlayers}`,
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

  // Host official podium text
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
  bg: string;
  surface: string;
  surface2: string;
  border: string;
  text: string;
  muted: string;
  faint: string;
  accent: string;
  accentShadow: string;
  accentSoft: string;
  onAccent: string;
  success: string;
  danger: string;
  teamA: string;
  teamAShadow: string;
  teamASoft: string;
  teamB: string;
  teamBShadow: string;
  teamBSoft: string;
}

function getCardPalette(theme: ShareCardTheme): CardPalette {
  if (theme === 'dark') {
    return {
      bg: '#12100D',
      surface: '#1C1915',
      surface2: '#262219',
      border: '#342F27',
      text: '#F5F1EA',
      muted: '#A8A096',
      faint: '#787066',
      accent: '#5B8DEF',
      accentShadow: '#0F2557',
      accentSoft: '#16284A',
      onAccent: '#12100D',
      success: '#34C48A',
      danger: '#FF6B6B',
      teamA: '#E07A4E',
      teamAShadow: '#5C2410',
      teamASoft: '#331B12',
      teamB: '#6B8AB8',
      teamBShadow: '#1D2E45',
      teamBSoft: '#152131',
    };
  }
  return {
    bg: '#FBF9F6',
    surface: '#FFFFFF',
    surface2: '#F4F1EC',
    border: '#E5DFD6',
    text: '#1A1713',
    muted: '#6B6259',
    faint: '#9B9186',
    accent: '#2563EB',
    accentShadow: '#1E3A8A',
    accentSoft: '#E0EBFF',
    onAccent: '#FFFFFF',
    success: '#1F9D6B',
    danger: '#C94040',
    teamA: '#C2562E',
    teamAShadow: '#732E14',
    teamASoft: '#FAEAE3',
    teamB: '#3D5A80',
    teamBShadow: '#20324A',
    teamBSoft: '#E7EEF5',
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

function drawFittedHeadline(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  maxSize: number,
  minSize: number,
  weight = 800,
) {
  let size = maxSize;
  ctx.font = `${weight} ${size}px ${DISPLAY_FONT}`;
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size -= 2;
    ctx.font = `${weight} ${size}px ${DISPLAY_FONT}`;
  }
  const clipped = fitText(ctx, text, maxWidth);
  ctx.fillText(clipped, x, y);
}

function drawMascotMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  palette: CardPalette,
  accentColor: string,
  accentSoft: string,
) {
  ctx.save();
  ctx.translate(x, y);
  const scale = size / 48;
  ctx.scale(scale, scale);

  // Squiggle spark above bowl
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(20, 12);
  ctx.bezierCurveTo(18, 6, 25, 4, 27, 9);
  ctx.bezierCurveTo(29, 12, 33, 6, 35, 11);
  ctx.stroke();

  // Bowl body
  ctx.fillStyle = accentSoft;
  ctx.strokeStyle = palette.text;
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(6, 20);
  ctx.lineTo(42, 20);
  ctx.arc(24, 20, 18, 0, Math.PI, false);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Happy eyes & smile
  ctx.fillStyle = palette.text;
  ctx.beginPath();
  ctx.arc(17, 27, 2.1, 0, Math.PI * 2);
  ctx.arc(31, 27, 2.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(24, 30, 4.2, 0.15 * Math.PI, 0.85 * Math.PI, false);
  ctx.stroke();

  ctx.restore();
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  palette: CardPalette,
  accentColor: string,
  celebratory: boolean,
) {
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, W, H);

  // Soft top accent aura
  const grad = ctx.createRadialGradient(W * 0.5, -H * 0.05, 40, W * 0.5, H * 0.08, W * 0.82);
  grad.addColorStop(0, `${accentColor}1E`);
  grad.addColorStop(1, `${accentColor}00`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle tabletop dot grid
  ctx.save();
  ctx.fillStyle = palette.border;
  ctx.globalAlpha = 0.55;
  const step = 36;
  for (let gx = step; gx < W; gx += step) {
    for (let gy = step; gy < H; gy += step) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Tasteful geometric confetti flecks for winners & podium cards
  if (celebratory) {
    const flecks = [
      { x: 0.09, y: 0.11, w: 18, h: 8, rot: -0.5, c: accentColor },
      { x: 0.16, y: 0.07, w: 10, h: 10, rot: 0.3, c: palette.teamA },
      { x: 0.88, y: 0.09, w: 20, h: 8, rot: 0.65, c: palette.success },
      { x: 0.82, y: 0.14, w: 11, h: 11, rot: -0.2, c: palette.teamA },
      { x: 0.92, y: 0.19, w: 14, h: 7, rot: -0.8, c: accentColor },
      { x: 0.07, y: 0.21, w: 13, h: 7, rot: 0.7, c: palette.success },
      { x: 0.24, y: 0.14, w: 8, h: 8, rot: 0.1, c: palette.teamB },
      { x: 0.74, y: 0.07, w: 9, h: 9, rot: 0.4, c: accentColor },
    ];
    ctx.save();
    ctx.globalAlpha = 0.78;
    for (const f of flecks) {
      ctx.save();
      ctx.translate(W * f.x, H * f.y);
      ctx.rotate(f.rot);
      ctx.fillStyle = f.c;
      if (f.w === f.h) {
        ctx.beginPath();
        ctx.arc(0, 0, f.w / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        roundRect(ctx, -f.w / 2, -f.h / 2, f.w, f.h, 3.5);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }
}

function drawTactileBadge(
  ctx: CanvasRenderingContext2D,
  label: string,
  cx: number,
  y: number,
  fill: string,
  shadow: string,
  ink: string,
  height = 54,
  fontSize = 22,
) {
  ctx.save();
  ctx.font = `800 ${fontSize}px ${MONO_FONT}`;
  const tw = ctx.measureText(label).width;
  const padX = 28;
  const w = tw + padX * 2;
  const x = cx - w / 2;

  // Hard tactile ledge
  ctx.fillStyle = shadow;
  roundRect(ctx, x, y + 6, w, height, 16);
  ctx.fill();

  // Main fill
  ctx.fillStyle = fill;
  roundRect(ctx, x, y, w, height, 16);
  ctx.fill();

  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, y + height / 2 + 1);
  ctx.restore();
}

function drawOutcomeStrip(
  ctx: CanvasRenderingContext2D,
  outcomes: ('correct' | 'wrong' | 'skipped')[],
  x: number,
  y: number,
  w: number,
  palette: CardPalette,
  maxRows = 2,
): number {
  if (outcomes.length === 0) return 0;
  const total = outcomes.length;
  const cols = total <= 10 ? total : total <= 20 ? 10 : total <= 30 ? 15 : 20;
  const rows = Math.min(maxRows, Math.ceil(total / cols));
  const gap = total <= 10 ? 12 : total <= 20 ? 10 : 7;
  const maxTile = total <= 10 ? 36 : total <= 20 ? 34 : 24;
  const tile = Math.min(maxTile, Math.floor((w - gap * (cols - 1)) / cols));
  const radius = Math.max(5, Math.round(tile * 0.28));

  let cursor = 0;
  for (let r = 0; r < rows; r += 1) {
    const itemsInRow = r === rows - 1 ? Math.min(cols, total - cursor) : cols;
    const rowW = itemsInRow * tile + (itemsInRow - 1) * gap;
    const startX = x + (w - rowW) / 2;
    const ry = y + r * (tile + gap);

    for (let c = 0; c < itemsInRow; c += 1) {
      const outcome = outcomes[cursor++];
      ctx.fillStyle =
        outcome === 'correct'
          ? palette.success
          : outcome === 'wrong'
            ? palette.danger
            : palette.surface2;
      roundRect(ctx, startX + c * (tile + gap), ry, tile, tile, radius);
      ctx.fill();

      if (outcome === 'skipped') {
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  return rows * tile + (rows - 1) * gap;
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  pad: number,
  leftText: string,
  palette: CardPalette,
) {
  const fy = H - pad;
  ctx.save();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad, fy - 42);
  ctx.lineTo(W - pad, fy - 42);
  ctx.stroke();

  ctx.font = `500 22px ${BODY_FONT}`;
  ctx.fillStyle = palette.faint;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(fitText(ctx, leftText, W - pad * 2 - 220), pad, fy - 8);

  ctx.font = `700 22px ${DISPLAY_FONT}`;
  ctx.fillStyle = palette.muted;
  ctx.textAlign = 'right';
  ctx.fillText('noggin', W - pad, fy - 8);
  ctx.restore();
}

function drawHeaderBrand(
  ctx: CanvasRenderingContext2D,
  W: number,
  pad: number,
  topY: number,
  roundLabel: string,
  dateLabel: string,
  palette: CardPalette,
  accentColor: string,
  accentSoft: string,
) {
  drawMascotMark(ctx, pad, topY - 4, 46, palette, accentColor, accentSoft);

  ctx.save();
  ctx.font = `700 32px ${DISPLAY_FONT}`;
  ctx.fillStyle = palette.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('noggin', pad + 58, topY + 20);

  ctx.font = `500 22px ${MONO_FONT}`;
  ctx.fillStyle = palette.faint;
  ctx.textAlign = 'right';
  const meta = dateLabel ? `${roundLabel} · ${dateLabel}` : roundLabel;
  ctx.fillText(fitText(ctx, meta, W - pad * 2 - 220), W - pad, topY + 20);
  ctx.restore();
}

function renderPlayerCard(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  payload: PlayerSharePayload,
  palette: CardPalette,
  isStory: boolean,
) {
  const brag = getBragCopy(payload);
  const accentColor =
    brag.teamAccent === 'A'
      ? palette.teamA
      : brag.teamAccent === 'B'
        ? palette.teamB
        : palette.accent;
  const accentShadow =
    brag.teamAccent === 'A'
      ? palette.teamAShadow
      : brag.teamAccent === 'B'
        ? palette.teamBShadow
        : palette.accentShadow;
  const accentSoft =
    brag.teamAccent === 'A'
      ? palette.teamASoft
      : brag.teamAccent === 'B'
        ? palette.teamBSoft
        : palette.accentSoft;

  drawBackdrop(ctx, W, H, palette, accentColor, brag.isWin);

  const pad = isStory ? 76 : 68;
  const innerW = W - pad * 2;
  const topY = isStory ? 110 : 54;
  const dateStr = formatShortDate();
  const roundLabel = `ROUND ${payload.roundNumber}`;

  drawHeaderBrand(ctx, W, pad, topY, roundLabel, dateStr, palette, accentColor, accentSoft);

  // Main Hero Panel
  const heroY = isStory ? 240 : 138;
  const heroH = isStory ? 660 : 410;

  // Hard tactile ledge on hero card
  ctx.fillStyle = palette.border;
  roundRect(ctx, pad, heroY + 8, innerW, heroH, 36);
  ctx.fill();

  ctx.fillStyle = palette.surface;
  ctx.strokeStyle = brag.isWin ? accentColor : palette.border;
  ctx.lineWidth = brag.isWin ? 3 : 2;
  roundRect(ctx, pad, heroY, innerW, heroH, 36);
  ctx.fill();
  ctx.stroke();

  // Badge pill
  const badgeY = heroY + (isStory ? 68 : 38);
  drawTactileBadge(
    ctx,
    brag.kicker,
    W / 2,
    badgeY,
    accentColor,
    accentShadow,
    palette.onAccent,
    isStory ? 62 : 50,
    isStory ? 24 : 20,
  );

  // Big Player / Team Name
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.text;
  drawFittedHeadline(
    ctx,
    brag.heroTitle,
    W / 2,
    heroY + (isStory ? 236 : 156),
    innerW - 84,
    isStory ? 94 : 74,
    40,
    800,
  );

  // Subhead (rank out of N)
  ctx.font = `600 ${isStory ? 31 : 25}px ${BODY_FONT}`;
  ctx.fillStyle = palette.muted;
  ctx.fillText(
    fitText(ctx, brag.heroSub, innerW - 84),
    W / 2,
    heroY + (isStory ? 320 : 216),
  );

  // Giant Score block
  const scoreDisplay =
    payload.playMode === 'team' && brag.isWin && payload.teamScores.length >= 2
      ? `${formatScore(payload.teamScores[0].average)} avg`
      : `${formatScore(payload.score)} pts`;

  ctx.font = `800 ${isStory ? 112 : 84}px ${MONO_FONT}`;
  ctx.fillStyle = accentColor;
  ctx.fillText(scoreDisplay, W / 2, heroY + (isStory ? 462 : 306));

  // Tagline
  ctx.font = `500 ${isStory ? 28 : 22}px ${BODY_FONT}`;
  ctx.fillStyle = palette.muted;
  ctx.fillText(
    fitText(ctx, brag.tagline, innerW - 84),
    W / 2,
    heroY + (isStory ? 574 : 368),
  );
  ctx.restore();

  // Earned Stats Strip
  const statsY = heroY + heroH + (isStory ? 44 : 28);
  const statsH = isStory ? 164 : 114;
  const summary = payload.summary;

  const statItems: { label: string; value: string }[] = [];
  if (summary && summary.questionsPlayed > 0) {
    const pct = Math.round((summary.correctCount / summary.questionsPlayed) * 100);
    statItems.push({
      label: 'ACCURACY',
      value: `${summary.correctCount}/${summary.questionsPlayed} (${pct}%)`,
    });
    statItems.push({
      label: 'BEST STREAK',
      value: `${summary.bestStreak}`,
    });
    if (summary.fastestCount > 0) {
      statItems.push({
        label: 'FASTEST',
        value: `${summary.fastestCount}×`,
      });
    } else {
      statItems.push({
        label: 'YOUR SCORE',
        value: `${formatScore(payload.score)}`,
      });
    }
  } else {
    statItems.push({ label: 'RANK', value: formatOrdinal(payload.rank) });
    statItems.push({ label: 'PLAYERS', value: `${payload.totalPlayers}` });
    statItems.push({ label: 'SCORE', value: `${formatScore(payload.score)}` });
  }

  const colGap = 18;
  const colW = (innerW - colGap * (statItems.length - 1)) / statItems.length;
  statItems.forEach((stat, idx) => {
    const sx = pad + idx * (colW + colGap);
    ctx.fillStyle = palette.surface;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    roundRect(ctx, sx, statsY, colW, statsH, 22);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${isStory ? 19 : 15}px ${MONO_FONT}`;
    ctx.fillStyle = palette.faint;
    ctx.fillText(stat.label, sx + colW / 2, statsY + (isStory ? 48 : 34));

    ctx.font = `700 ${isStory ? 38 : 28}px ${MONO_FONT}`;
    ctx.fillStyle = palette.text;
    ctx.fillText(
      fitText(ctx, stat.value, colW - 28),
      sx + colW / 2,
      statsY + (isStory ? 108 : 76),
    );
    ctx.restore();
  });

  // Spoiler-free answer outcome strip
  let nextY = statsY + statsH + (isStory ? 48 : 26);
  if (summary && summary.outcomes.length > 0) {
    ctx.save();
    ctx.font = `700 ${isStory ? 18 : 15}px ${MONO_FONT}`;
    ctx.fillStyle = palette.faint;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('ANSWER TRAIL', W / 2, nextY);
    ctx.restore();

    const stripH = drawOutcomeStrip(
      ctx,
      summary.outcomes,
      pad + 16,
      nextY + (isStory ? 34 : 26),
      innerW - 32,
      palette,
      isStory ? 3 : 2,
    );
    nextY += (isStory ? 34 : 26) + stripH + (isStory ? 48 : 28);
  }

  // Mini Top-3 Leaderboard (shows who you beat!)
  const topEntries = payload.leaderboard.slice(0, isStory ? 5 : 3);
  const availH = H - pad - 60 - nextY;
  const rowH = isStory ? 74 : 56;
  const maxFitRows = Math.max(0, Math.floor((availH - 44) / rowH));
  const visibleRows = topEntries.slice(0, maxFitRows);

  if (visibleRows.length > 0) {
    const boxH = visibleRows.length * rowH;
    const boxY = isStory ? nextY + 34 : H - pad - 64 - boxH;

    ctx.save();
    ctx.font = `700 ${isStory ? 18 : 15}px ${MONO_FONT}`;
    ctx.fillStyle = palette.faint;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('TOP STANDINGS', pad + 6, boxY - 12);
    ctx.restore();

    ctx.fillStyle = palette.surface;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    roundRect(ctx, pad, boxY, innerW, boxH, 24);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    roundRect(ctx, pad, boxY, innerW, boxH, 24);
    ctx.clip();

    visibleRows.forEach((entry, idx) => {
      const ry = boxY + idx * rowH;
      const isMe = entry.id === payload.playerId;

      if (isMe) {
        ctx.fillStyle = accentSoft;
        ctx.fillRect(pad, ry, innerW, rowH);
      }
      if (idx > 0) {
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(pad, ry);
        ctx.lineTo(pad + innerW, ry);
        ctx.stroke();
      }

      ctx.textBaseline = 'middle';
      ctx.font = `700 ${isStory ? 24 : 20}px ${MONO_FONT}`;
      ctx.fillStyle = entry.rank === 1 ? accentColor : palette.faint;
      ctx.textAlign = 'left';
      ctx.fillText(`${entry.rank}.`, pad + 28, ry + rowH / 2);

      ctx.font = `${isMe ? 700 : 600} ${isStory ? 27 : 22}px ${DISPLAY_FONT}`;
      ctx.fillStyle = palette.text;
      const label = isMe ? `${entry.name} (You)` : entry.name;
      ctx.fillText(fitText(ctx, label, innerW - 260), pad + 82, ry + rowH / 2);

      ctx.font = `700 ${isStory ? 25 : 20}px ${MONO_FONT}`;
      ctx.fillStyle = isMe ? accentColor : palette.muted;
      ctx.textAlign = 'right';
      ctx.fillText(`${formatScore(entry.score)} pts`, pad + innerW - 28, ry + rowH / 2);
    });
    ctx.restore();
  }

  const titleStr = payload.roundTitle.trim() || 'Noggin Round';
  drawFooter(ctx, W, H, pad, `${titleStr} · a score nobody lets you forget`, palette);
}

function renderHostCard(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  payload: HostSharePayload,
  palette: CardPalette,
  isStory: boolean,
) {
  const isTeam = payload.playMode === 'team' && payload.teamScores.length >= 2;
  const teamLeader = isTeam ? payload.teamScores[0] : null;
  const teamTrailer = isTeam ? payload.teamScores[1] : null;
  const isTeamTie = Boolean(teamLeader && teamTrailer && teamLeader.average === teamTrailer.average);

  const accentColor =
    teamLeader && !isTeamTie
      ? teamLeader.team === 'A'
        ? palette.teamA
        : palette.teamB
      : palette.accent;
  const accentShadow =
    teamLeader && !isTeamTie
      ? teamLeader.team === 'A'
        ? palette.teamAShadow
        : palette.teamBShadow
      : palette.accentShadow;
  const accentSoft =
    teamLeader && !isTeamTie
      ? teamLeader.team === 'A'
        ? palette.teamASoft
        : palette.teamBSoft
      : palette.accentSoft;

  drawBackdrop(ctx, W, H, palette, accentColor, true);

  const pad = isStory ? 76 : 68;
  const innerW = W - pad * 2;
  const topY = isStory ? 110 : 54;
  drawHeaderBrand(
    ctx,
    W,
    pad,
    topY,
    `ROUND ${payload.roundNumber}`,
    formatShortDate(),
    palette,
    accentColor,
    accentSoft,
  );

  // Title block
  const badgeY = isStory ? 236 : 138;
  drawTactileBadge(
    ctx,
    'FINAL RESULTS',
    W / 2,
    badgeY,
    accentColor,
    accentShadow,
    palette.onAccent,
    isStory ? 58 : 48,
    isStory ? 22 : 19,
  );

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.text;
  drawFittedHeadline(
    ctx,
    payload.roundTitle.trim() || 'Noggin Round',
    W / 2,
    badgeY + (isStory ? 132 : 98),
    innerW,
    isStory ? 66 : 52,
    30,
    800,
  );
  ctx.font = `500 ${isStory ? 27 : 21}px ${BODY_FONT}`;
  ctx.fillStyle = palette.muted;
  ctx.fillText(
    `${payload.leaderboard.length} players · ${payload.questionsPlayed} questions`,
    W / 2,
    badgeY + (isStory ? 188 : 142),
  );
  ctx.restore();

  let cursorY = badgeY + (isStory ? 250 : 184);

  if (isTeam && teamLeader && teamTrailer) {
    // Team scoreboard cards
    const cardH = isStory ? 250 : 186;
    const gap = 22;
    const halfW = (innerW - gap) / 2;

    [teamLeader, teamTrailer].forEach((team, idx) => {
      const tx = pad + idx * (halfW + gap);
      const isWinner = !isTeamTie && idx === 0;
      const tColor = team.team === 'A' ? palette.teamA : palette.teamB;
      const tSoft = team.team === 'A' ? palette.teamASoft : palette.teamBSoft;

      if (isWinner) {
        ctx.fillStyle = team.team === 'A' ? palette.teamAShadow : palette.teamBShadow;
        roundRect(ctx, tx, cursorY + 7, halfW, cardH, 28);
        ctx.fill();
      }

      ctx.fillStyle = isWinner ? tSoft : palette.surface;
      ctx.strokeStyle = isWinner ? tColor : palette.border;
      ctx.lineWidth = isWinner ? 3 : 2;
      roundRect(ctx, tx, cursorY, halfW, cardH, 28);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${isStory ? 19 : 15}px ${MONO_FONT}`;
      ctx.fillStyle = tColor;
      ctx.fillText(
        isTeamTie ? 'TIED' : isWinner ? 'WINNER' : 'RUNNER-UP',
        tx + halfW / 2,
        cursorY + (isStory ? 48 : 36),
      );

      ctx.font = `800 ${isStory ? 42 : 32}px ${DISPLAY_FONT}`;
      ctx.fillStyle = palette.text;
      ctx.fillText(
        fitText(ctx, team.name, halfW - 36),
        tx + halfW / 2,
        cursorY + (isStory ? 106 : 82),
      );

      ctx.font = `800 ${isStory ? 56 : 42}px ${MONO_FONT}`;
      ctx.fillStyle = tColor;
      ctx.fillText(
        `${formatScore(team.average)} avg`,
        tx + halfW / 2,
        cursorY + (isStory ? 174 : 132),
      );

      ctx.font = `500 ${isStory ? 20 : 16}px ${BODY_FONT}`;
      ctx.fillStyle = palette.muted;
      ctx.fillText(
        `${team.playerCount} ${team.playerCount === 1 ? 'player' : 'players'} · ${formatScore(team.total)} total`,
        tx + halfW / 2,
        cursorY + (isStory ? 218 : 162),
      );
      ctx.restore();
    });

    cursorY += cardH + (isStory ? 72 : 46);
  }

  // Visual 3-step Podium
  const first = payload.leaderboard[0];
  const second = payload.leaderboard[1];
  const third = payload.leaderboard[2];

  const podiumGap = 20;
  const colW = (innerW - podiumGap * 2) / 3;
  const maxBarH = isStory ? (isTeam ? 240 : 320) : isTeam ? 150 : 210;
  const podiumBaseY = cursorY + (isStory ? 110 : 88) + maxBarH;

  const slots = [
    {
      entry: second,
      rank: '2',
      h: Math.round(maxBarH * 0.72),
      fill: palette.teamBSoft,
      stroke: palette.border,
      ink: palette.teamB,
      shadow: palette.border,
    },
    {
      entry: first,
      rank: '1',
      h: maxBarH,
      fill: accentSoft,
      stroke: accentColor,
      ink: accentColor,
      shadow: accentShadow,
    },
    {
      entry: third,
      rank: '3',
      h: Math.round(maxBarH * 0.54),
      fill: palette.teamASoft,
      stroke: palette.border,
      ink: palette.teamA,
      shadow: palette.border,
    },
  ];

  slots.forEach((slot, idx) => {
    const sx = pad + idx * (colW + podiumGap);
    const by = podiumBaseY - slot.h;

    if (slot.entry) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.font = `700 ${isStory ? 30 : 24}px ${DISPLAY_FONT}`;
      ctx.fillStyle = palette.text;
      ctx.fillText(fitText(ctx, slot.entry.name, colW - 12), sx + colW / 2, by - (isStory ? 44 : 34));

      ctx.font = `600 ${isStory ? 23 : 18}px ${MONO_FONT}`;
      ctx.fillStyle = palette.muted;
      ctx.fillText(
        `${formatScore(slot.entry.score)} pts`,
        sx + colW / 2,
        by - (isStory ? 14 : 10),
      );
      ctx.restore();

      // Tactile ledge
      ctx.fillStyle = slot.shadow;
      roundRect(ctx, sx, by + 6, colW, slot.h, 24);
      ctx.fill();

      ctx.fillStyle = slot.fill;
      ctx.strokeStyle = slot.stroke;
      ctx.lineWidth = slot.rank === '1' ? 3 : 2;
      roundRect(ctx, sx, by, colW, slot.h, 24);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.font = `800 ${isStory ? 68 : 50}px ${MONO_FONT}`;
      ctx.fillStyle = slot.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(slot.rank, sx + colW / 2, by + slot.h / 2);
      ctx.restore();
    } else {
      ctx.fillStyle = palette.surface2;
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 2;
      roundRect(ctx, sx, by, colW, slot.h, 24);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.font = `700 ${isStory ? 52 : 38}px ${MONO_FONT}`;
      ctx.fillStyle = palette.faint;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(slot.rank, sx + colW / 2, by + slot.h / 2);
      ctx.restore();
    }
  });

  // Remaining leaderboard rows
  const rest = payload.leaderboard.slice(3);
  const listTopY = podiumBaseY + (isStory ? 56 : 36);
  const availH = H - pad - 60 - listTopY;
  const rowH = isStory ? 72 : 52;
  const maxRows = Math.max(0, Math.floor(availH / rowH));
  const shown = rest.slice(0, maxRows);

  if (shown.length > 0) {
    const boxH = shown.length * rowH;
    ctx.fillStyle = palette.surface;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    roundRect(ctx, pad, listTopY, innerW, boxH, 24);
    ctx.fill();
    ctx.stroke();

    shown.forEach((entry, idx) => {
      const ry = listTopY + idx * rowH;
      if (idx > 0) {
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(pad, ry);
        ctx.lineTo(pad + innerW, ry);
        ctx.stroke();
      }
      ctx.save();
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${isStory ? 23 : 19}px ${MONO_FONT}`;
      ctx.fillStyle = palette.faint;
      ctx.textAlign = 'left';
      ctx.fillText(`${entry.rank}.`, pad + 28, ry + rowH / 2);

      ctx.font = `600 ${isStory ? 26 : 21}px ${DISPLAY_FONT}`;
      ctx.fillStyle = palette.text;
      ctx.fillText(fitText(ctx, entry.name, innerW - 240), pad + 82, ry + rowH / 2);

      ctx.font = `700 ${isStory ? 24 : 19}px ${MONO_FONT}`;
      ctx.fillStyle = palette.muted;
      ctx.textAlign = 'right';
      ctx.fillText(`${formatScore(entry.score)} pts`, pad + innerW - 28, ry + rowH / 2);
      ctx.restore();
    });
  }

  drawFooter(ctx, W, H, pad, 'Official scoreboard · a score nobody lets you forget', palette);
}

/**
 * Renders the victory/podium share card onto an offscreen canvas and returns a PNG Blob + Data URL.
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

  const W = 1080;
  const H = format === 'story' ? 1920 : 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas for share card.');
  }

  const palette = getCardPalette(theme);
  if (payload.kind === 'player') {
    renderPlayerCard(ctx, W, H, payload, palette, format === 'story');
  } else {
    renderHostCard(ctx, W, H, payload, palette, format === 'story');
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
