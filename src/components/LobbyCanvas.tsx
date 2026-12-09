import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Crown,
  LayoutGrid,
  List,
  Maximize2,
  Minus,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { ActiveCheerBurst } from '../lib/useCheerFeed';
import type { PlayMode, TeamId } from '../shared/types';
import { CheerBadge } from './CheerBadge';

export interface LobbyAvatarPlayer {
  id: string;
  name: string;
  connected: boolean;
  team?: TeamId | null;
  isTeamRep?: boolean;
  voteCount?: number;
}

interface LobbyCanvasProps {
  players: LobbyAvatarPlayer[];
  myPlayerId?: string;
  playMode?: PlayMode;
  teamAName?: string | null;
  teamBName?: string | null;
  canKick?: boolean;
  onKickPlayer?: (playerId: string) => void;
  onSwapPlayerTeam?: (playerId: string) => void;
  onSetTeamRep?: (team: TeamId, playerId: string) => void;
  activeCheers?: Record<string, ActiveCheerBurst>;
  heightClassName?: string;
  subtitle?: string;
}

interface AvatarNode {
  id: string;
  name: string;
  connected: boolean;
  team: TeamId | null;
  isTeamRep: boolean;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  radius: number;
  labelHalfW: number;
  phase: number;
  bobSpeed: number;
  scale: number;
  hopOffset: number;
  hopVel: number;
  seed: number;
}

interface CameraState {
  x: number;
  y: number;
  zoom: number;
  targetX: number;
  targetY: number;
  targetZoom: number;
  userMoved: boolean;
}

interface SparkleParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  colorIndex: number;
  shape: number;
}

interface TapRipple {
  x: number;
  y: number;
  life: number;
  maxLife: number;
}

interface ThemeColors {
  bg: string;
  surface: string;
  surface2: string;
  border: string;
  text: string;
  textMuted: string;
  textFaint: string;
  accent: string;
  accentSoft: string;
  onAccent: string;
  teamA: string;
  teamASoft: string;
  teamB: string;
  teamBSoft: string;
  optA: string;
  optASoft: string;
  optB: string;
  optBSoft: string;
  optC: string;
  optCSoft: string;
  optD: string;
  optDSoft: string;
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function readThemeColors(el: HTMLElement): ThemeColors {
  const styles = getComputedStyle(el);
  const get = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  const teamA = get('--team-a', '#C2562E');
  const teamASoft = get('--team-a-soft', '#FAEAE3');
  const teamB = get('--team-b', '#3D5A80');
  const teamBSoft = get('--team-b-soft', '#E7EEF5');
  return {
    bg: get('--bg', '#FBF9F6'),
    surface: get('--surface', '#FFFFFF'),
    surface2: get('--surface-2', '#F4F1EC'),
    border: get('--border', '#EAE5DE'),
    text: get('--text', '#1A1713'),
    textMuted: get('--text-muted', '#6B6259'),
    textFaint: get('--text-faint', '#A39A90'),
    accent: get('--accent', '#2563EB'),
    accentSoft: get('--accent-soft', '#E0EBFF'),
    onAccent: get('--btn-primary-text', '#FFFFFF'),
    teamA,
    teamASoft,
    teamB,
    teamBSoft,
    optA: get('--opt-a', '#2563EB'),
    optASoft: get('--opt-a-soft', '#E0EBFF'),
    optB: get('--opt-b', '#0F766E'),
    optBSoft: get('--opt-b-soft', '#E4F4F2'),
    optC: teamA,
    optCSoft: teamASoft,
    optD: teamB,
    optDSoft: teamBSoft,
  };
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

const LABEL_FONT_SIZE = 10.5;
const LABEL_SPOTLIT_FONT_SIZE = 11.5;
const LABEL_PAD_H = 12;
const LABEL_MAX_TEXT_W = 90;
const LABEL_SPOTLIT_MAX_TEXT_W = 200;
const LABEL_FONT_FAMILY = '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif';
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function seededUnit(seed: number, salt: number): number {
  let x = (seed ^ Math.imul(salt + 1, 2246822519)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 3266489917) >>> 0;
  x = (x ^ (x >>> 13)) >>> 0;
  return x / 4294967296;
}

function getBaseRadius(count: number): number {
  if (count <= 3) return 21;
  if (count <= 6) return 19;
  if (count <= 16) return 17;
  return 16;
}

function getTokenVerticalMetrics(radius: number) {
  // Top covers outer halo / tallest accessory (sprout, beanie pom, cat ears)
  const topExtent = radius * 1.28 + 3;
  // Bottom covers gap + 18px horizontal nameplate + hairline border
  const bottomExtent = radius * 1.16 + 24;
  return { topExtent, bottomExtent };
}

function formatYouLabel(
  ctx: CanvasRenderingContext2D,
  name: string,
  maxWidth: number,
): string {
  const full = `${name} (You)`;
  if (ctx.measureText(full).width <= maxWidth) return full;
  const suffix = ' (You)';
  const suffixW = ctx.measureText(suffix).width;
  if (maxWidth - suffixW >= 24) {
    return `${fitText(ctx, name, maxWidth - suffixW)}${suffix}`;
  }
  return fitText(ctx, name, maxWidth);
}

function measureNameplateWidth(
  ctx: CanvasRenderingContext2D | null,
  name: string,
  isMe: boolean,
): number {
  if (!ctx) {
    const rawLen = isMe ? name.length + 6 : name.length;
    return Math.min(LABEL_MAX_TEXT_W, Math.max(24, rawLen * 6.9)) + LABEL_PAD_H;
  }
  ctx.font = `700 ${LABEL_FONT_SIZE}px ${LABEL_FONT_FAMILY}`;
  const display = isMe
    ? formatYouLabel(ctx, name, LABEL_MAX_TEXT_W)
    : fitText(ctx, name, LABEL_MAX_TEXT_W);
  return Math.ceil(ctx.measureText(display).width) + LABEL_PAD_H;
}

interface ScatterSeat {
  id: string;
  x: number;
  y: number;
  seed: number;
  labelHalfW: number;
}

interface TeamSplitMeta {
  axis: 'vertical' | 'horizontal';
  headerH: number;
  splitPos: number;
  countA: number;
  countB: number;
  repAName: string | null;
  repBName: string | null;
}

interface ScatterLayout {
  worldW: number;
  worldH: number;
  radius: number;
  overflows: boolean;
  seatsById: Map<string, ScatterSeat>;
  teamSplit: TeamSplitMeta | null;
}

function solveScatterGroup(
  players: LobbyAvatarPlayer[],
  myPlayerId: string | undefined,
  zoneW: number,
  zoneH: number,
  radius: number,
  topExtent: number,
  bottomExtent: number,
  ctx: CanvasRenderingContext2D | null,
): { groupW: number; groupH: number; seats: ScatterSeat[] } {
  const n = players.length;
  if (n === 0) {
    return { groupW: zoneW, groupH: zoneH, seats: [] };
  }

  const gapHalfX = 10;
  const gapY = 17;
  const boxH = topExtent + bottomExtent + gapY;
  const outerPadX = 14;
  const outerPadY = 12;
  const driftPadY = 4;

  const items = players.map((p) => {
    const seed = hashString(`${p.id}:${p.name}`);
    const isMe = p.id === myPlayerId;
    const plateW = measureNameplateWidth(ctx, p.name, isMe);
    const visualHalfW = Math.max(radius * 1.28 + 2, plateW / 2);
    return {
      id: p.id,
      seed,
      x: 0,
      y: 0,
      labelHalfW: plateW / 2,
      visualHalfW,
      halfW: visualHalfW + gapHalfX,
    };
  });

  if (n === 1) {
    const opticalY = -(bottomExtent - topExtent) / 2;
    const neededW = items[0].visualHalfW * 2 + outerPadX * 2;
    const neededH = topExtent + bottomExtent + outerPadY * 2;
    const groupW = Math.max(zoneW, neededW);
    const groupH = Math.max(zoneH, neededH);
    return {
      groupW,
      groupH,
      seats: [
        {
          id: items[0].id,
          x: groupW / 2,
          y: groupH / 2 + opticalY,
          seed: items[0].seed,
          labelHalfW: items[0].labelHalfW,
        },
      ],
    };
  }

  const aspect = Math.max(0.75, Math.min(2.6, zoneW / Math.max(120, zoneH)));
  const scaleX = Math.pow(aspect, 0.58);
  const scaleY = 1 / scaleX;
  const roomSeed = items[0].seed;
  const baseAngle = seededUnit(roomSeed, 11) * Math.PI * 2;
  const totalBoxArea = items.reduce((sum, it) => sum + it.halfW * 2 * boxH, 0);

  if (n === 2) {
    const tiltSign = (roomSeed & 1) === 0 ? 1 : -1;
    const angle = tiltSign * (0.2 + seededUnit(roomSeed, 17) * 0.28);
    const minSpan = items[0].halfW + items[1].halfW + 18;
    const cozySpan = Math.min(Math.max(minSpan, zoneW * 0.36), Math.max(minSpan, 165));
    items[0].x = -Math.cos(angle) * (cozySpan / 2);
    items[0].y = -Math.sin(angle) * (cozySpan / 2);
    items[1].x = Math.cos(angle) * (cozySpan / 2);
    items[1].y = Math.sin(angle) * (cozySpan / 2);
  } else if (n === 3) {
    const baseR = Math.min(Math.max(68, Math.min(zoneW, zoneH) * 0.31), 112);
    for (let i = 0; i < 3; i++) {
      const a = baseAngle + (i * Math.PI * 2) / 3 + (seededUnit(items[i].seed, 23) - 0.5) * 0.38;
      const dist = baseR * (0.88 + seededUnit(items[i].seed, 29) * 0.24);
      items[i].x = Math.cos(a) * dist * scaleX;
      items[i].y = Math.sin(a) * dist * scaleY;
    }
  } else {
    const spreadFactor = n <= 6 ? 1.34 : n <= 12 ? 1.26 : 1.2;
    const areaRadius = Math.sqrt((totalBoxArea * spreadFactor) / Math.PI);
    const roomRadius = Math.min((zoneW - outerPadX * 2) / scaleX, (zoneH - outerPadY * 2) / scaleY) * 0.36;
    const cloudR = n <= 8 ? Math.max(areaRadius, Math.min(roomRadius, areaRadius * 1.18)) : areaRadius;

    for (let i = 0; i < n; i++) {
      const s = items[i].seed;
      const jitterU = (seededUnit(s, 31) - 0.5) * 0.28;
      const u = Math.max(0.03, (i + 0.42 + jitterU) / n);
      const angle = baseAngle + i * GOLDEN_ANGLE + (seededUnit(s, 37) - 0.5) * 0.48;
      const rDist = Math.sqrt(u) * cloudR * (0.9 + seededUnit(s, 41) * 0.2);
      items[i].x = Math.cos(angle) * rDist * scaleX;
      items[i].y = Math.sin(angle) * rDist * scaleY;
    }
  }

  const envelopeArea = totalBoxArea * (n <= 8 ? 1.38 : n <= 18 ? 1.3 : 1.22);
  const softHalfW = Math.max(
    (zoneW - outerPadX * 2) * 0.48,
    Math.sqrt(envelopeArea * aspect) * 0.52,
  );
  const softHalfH = Math.max(
    (zoneH - outerPadY * 2) * 0.44,
    softHalfW / (aspect * 1.06),
  );

  const relaxIters = n <= 40 ? 90 : 65;
  for (let iter = 0; iter < relaxIters; iter++) {
    let anyOverlap = false;

    for (let i = 0; i < n; i++) {
      const a = items[i];
      for (let j = i + 1; j < n; j++) {
        const b = items[j];
        const reqX = a.halfW + b.halfW;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const ox = reqX - Math.abs(dx);
        const oy = boxH - Math.abs(dy);

        if (ox > 0 && oy > 0) {
          anyOverlap = true;
          const pairHash = a.seed ^ b.seed;
          const sx = Math.abs(dx) < 0.01 ? ((pairHash & 1) === 0 ? 1 : -1) : Math.sign(dx);
          const sy = Math.abs(dy) < 0.01 ? ((pairHash & 2) === 0 ? 1 : -1) : Math.sign(dy);
          const relX = ox / reqX;
          const relY = oy / boxH;

          if (relX < relY) {
            const pushX = ox * 0.52;
            a.x -= sx * pushX;
            b.x += sx * pushX;
            if (Math.abs(relX - relY) < 0.28) {
              const slipY = Math.min(oy, ox) * 0.14;
              a.y -= sy * slipY;
              b.y += sy * slipY;
            }
          } else {
            const pushY = oy * 0.52;
            a.y -= sy * pushY;
            b.y += sy * pushY;
            if (Math.abs(relX - relY) < 0.28) {
              const slipX = Math.min(ox, oy) * 0.14;
              a.x -= sx * slipX;
              b.x += sx * slipX;
            }
          }
        }
      }
    }

    if (iter < 42) {
      const pull = (1 - iter / 42) * (n <= 6 ? 0.018 : 0.032);
      for (let i = 0; i < n; i++) {
        items[i].x -= items[i].x * (pull / Math.max(0.85, scaleX));
        items[i].y -= items[i].y * (pull / Math.max(0.85, scaleY));
      }
    }

    if (iter < relaxIters - 25) {
      const contain = 0.24;
      for (let i = 0; i < n; i++) {
        const it = items[i];
        const limX = Math.max(0, softHalfW - it.visualHalfW);
        const limTop = Math.max(0, softHalfH - topExtent);
        const limBot = Math.max(0, softHalfH - bottomExtent);
        if (it.x > limX) it.x -= (it.x - limX) * contain;
        else if (it.x < -limX) it.x += (-limX - it.x) * contain;
        if (it.y > limBot) it.y -= (it.y - limBot) * contain;
        else if (it.y < -limTop) it.y += (-limTop - it.y) * contain;
      }
    } else if (!anyOverlap) {
      break;
    }
  }

  for (let pass = 0; pass < 45; pass++) {
    let hadOverlap = false;
    for (let i = 0; i < n; i++) {
      const a = items[i];
      for (let j = i + 1; j < n; j++) {
        const b = items[j];
        const reqX = a.halfW + b.halfW;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const ox = reqX - Math.abs(dx);
        const oy = boxH - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          hadOverlap = true;
          const pairHash = a.seed ^ b.seed;
          const sx = Math.abs(dx) < 0.01 ? ((pairHash & 1) === 0 ? 1 : -1) : Math.sign(dx);
          const sy = Math.abs(dy) < 0.01 ? ((pairHash & 2) === 0 ? 1 : -1) : Math.sign(dy);
          if (ox <= oy) {
            const p = ox / 2 + 0.75;
            a.x -= sx * p;
            b.x += sx * p;
          } else {
            const p = oy / 2 + 0.75;
            a.y -= sy * p;
            b.y += sy * p;
          }
        }
      }
    }
    if (!hadOverlap) break;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const it of items) {
    if (it.x - it.visualHalfW - 3 < minX) minX = it.x - it.visualHalfW - 3;
    if (it.x + it.visualHalfW + 3 > maxX) maxX = it.x + it.visualHalfW + 3;
    if (it.y - topExtent - driftPadY < minY) minY = it.y - topExtent - driftPadY;
    if (it.y + bottomExtent + driftPadY > maxY) maxY = it.y + bottomExtent + driftPadY;
  }

  const neededW = maxX - minX + outerPadX * 2;
  const neededH = maxY - minY + outerPadY * 2;
  const groupW = Math.max(zoneW, neededW);
  const groupH = Math.max(zoneH, neededH);

  const shiftX = groupW / 2 - (minX + maxX) / 2;
  const shiftY = groupH / 2 - (minY + maxY) / 2;

  return {
    groupW,
    groupH,
    seats: items.map((it) => ({
      id: it.id,
      x: it.x + shiftX,
      y: it.y + shiftY,
      seed: it.seed,
      labelHalfW: it.labelHalfW,
    })),
  };
}

function computeScatterLayout(
  players: LobbyAvatarPlayer[],
  myPlayerId: string | undefined,
  playMode: PlayMode,
  viewW: number,
  viewH: number,
  ctx: CanvasRenderingContext2D | null,
): ScatterLayout {
  if (playMode === 'team') {
    const teamA = players.filter((p) => p.team === 'A');
    const teamB = players.filter((p) => p.team === 'B');
    const repA = teamA.find((p) => p.isTeamRep) ?? null;
    const repB = teamB.find((p) => p.isTeamRep) ?? null;
    const maxSide = Math.max(1, teamA.length, teamB.length);
    const radius = getBaseRadius(Math.max(1, Math.min(20, Math.max(maxSide, Math.ceil(players.length / 2)))));
    const metrics = getTokenVerticalMetrics(radius);
    const topExtent = metrics.topExtent + 7;
    const bottomExtent = metrics.bottomExtent;

    const axis: 'vertical' | 'horizontal' = viewW >= 460 ? 'vertical' : 'horizontal';

    if (axis === 'vertical') {
      const headerH = 38;
      const targetZoneW = viewW / 2;
      const targetZoneH = Math.max(130, viewH - headerH);
      const groupA = solveScatterGroup(
        teamA,
        myPlayerId,
        targetZoneW,
        targetZoneH,
        radius,
        topExtent,
        bottomExtent,
        ctx,
      );
      const groupB = solveScatterGroup(
        teamB,
        myPlayerId,
        targetZoneW,
        targetZoneH,
        radius,
        topExtent,
        bottomExtent,
        ctx,
      );

      const halfW = Math.max(targetZoneW, groupA.groupW, groupB.groupW);
      const contentH = Math.max(targetZoneH, groupA.groupH, groupB.groupH);
      const worldW = halfW * 2;
      const worldH = headerH + contentH;
      const overflows = worldW > viewW + 1 || worldH > viewH + 1;

      const seatsById = new Map<string, ScatterSeat>();
      const offAX = (halfW - groupA.groupW) / 2;
      const offAY = headerH + (contentH - groupA.groupH) / 2;
      for (const s of groupA.seats) {
        seatsById.set(s.id, { ...s, x: s.x + offAX, y: s.y + offAY });
      }

      const offBX = halfW + (halfW - groupB.groupW) / 2;
      const offBY = headerH + (contentH - groupB.groupH) / 2;
      for (const s of groupB.seats) {
        seatsById.set(s.id, { ...s, x: s.x + offBX, y: s.y + offBY });
      }

      return {
        worldW,
        worldH,
        radius,
        overflows,
        seatsById,
        teamSplit: {
          axis: 'vertical',
          headerH,
          splitPos: halfW,
          countA: teamA.length,
          countB: teamB.length,
          repAName: repA?.name ?? null,
          repBName: repB?.name ?? null,
        },
      };
    }

    // Horizontal (top / bottom) split for narrow mobile viewports so avatars stay spacious
    const headerH = 32;
    const targetZoneW = viewW;
    const targetZoneH = Math.max(94, (viewH - headerH * 2) / 2);
    const groupA = solveScatterGroup(
      teamA,
      myPlayerId,
      targetZoneW,
      targetZoneH,
      radius,
      topExtent,
      bottomExtent,
      ctx,
    );
    const groupB = solveScatterGroup(
      teamB,
      myPlayerId,
      targetZoneW,
      targetZoneH,
      radius,
      topExtent,
      bottomExtent,
      ctx,
    );

    const worldW = Math.max(targetZoneW, groupA.groupW, groupB.groupW);
    const halfContentH = Math.max(targetZoneH, groupA.groupH, groupB.groupH);
    const halfH = headerH + halfContentH;
    const worldH = halfH * 2;
    const overflows = worldW > viewW + 1 || worldH > viewH + 1;

    const seatsById = new Map<string, ScatterSeat>();
    const offAX = (worldW - groupA.groupW) / 2;
    const offAY = headerH + (halfContentH - groupA.groupH) / 2;
    for (const s of groupA.seats) {
      seatsById.set(s.id, { ...s, x: s.x + offAX, y: s.y + offAY });
    }

    const offBX = (worldW - groupB.groupW) / 2;
    const offBY = halfH + headerH + (halfContentH - groupB.groupH) / 2;
    for (const s of groupB.seats) {
      seatsById.set(s.id, { ...s, x: s.x + offBX, y: s.y + offBY });
    }

    return {
      worldW,
      worldH,
      radius,
      overflows,
      seatsById,
      teamSplit: {
        axis: 'horizontal',
        headerH,
        splitPos: halfH,
        countA: teamA.length,
        countB: teamB.length,
        repAName: repA?.name ?? null,
        repBName: repB?.name ?? null,
      },
    };
  }

  const n = players.length;
  const radius = getBaseRadius(Math.max(1, n));
  if (n === 0) {
    return { worldW: viewW, worldH: viewH, radius, overflows: false, seatsById: new Map(), teamSplit: null };
  }

  const { topExtent, bottomExtent } = getTokenVerticalMetrics(radius);
  const solved = solveScatterGroup(
    players,
    myPlayerId,
    viewW,
    viewH,
    radius,
    topExtent,
    bottomExtent,
    ctx,
  );
  const seatsById = new Map<string, ScatterSeat>();
  for (const s of solved.seats) {
    seatsById.set(s.id, s);
  }
  return {
    worldW: solved.groupW,
    worldH: solved.groupH,
    radius,
    overflows: solved.groupW > viewW + 1 || solved.groupH > viewH + 1,
    seatsById,
    teamSplit: null,
  };
}

function getTokenMotion(node: AvatarNode, timeSec: number) {
  // Lively bounded sway kept strictly inside each node's collision cushion
  const driftX = Math.sin(timeSec * 0.68 + node.phase) * 2.0;
  const driftY = Math.cos(timeSec * 0.86 + node.phase * 1.3) * 1.4;
  const bob = Math.sin(timeSec * node.bobSpeed + node.phase) * 1.7;
  const tilt =
    Math.sin(timeSec * 1.1 + node.phase) * 0.032 +
    (node.hopOffset < -1 ? Math.sin(node.phase) * 0.1 : 0);
  return {
    cx: node.x + driftX,
    cy: node.y + driftY + bob + node.hopOffset,
    bob,
    tilt,
  };
}

function getAvatarSlotPalette(node: AvatarNode, colors: ThemeColors, isMe: boolean, playMode: PlayMode) {
  if (playMode === 'team') {
    if (node.team === 'A') {
      return { fill: colors.teamASoft, stroke: colors.teamA, sweater: colors.teamA };
    }
    if (node.team === 'B') {
      return { fill: colors.teamBSoft, stroke: colors.teamB, sweater: colors.teamB };
    }
  }
  const paletteSlots = [
    { fill: colors.optASoft, stroke: colors.optA, sweater: colors.optA },
    { fill: colors.optBSoft, stroke: colors.optB, sweater: colors.optB },
    { fill: colors.optCSoft, stroke: colors.optC, sweater: colors.optC },
    { fill: colors.optDSoft, stroke: colors.optD, sweater: colors.optD },
  ];
  return isMe ? paletteSlots[0] : paletteSlots[node.seed % paletteSlots.length];
}

function drawRepCrown(ctx: CanvasRenderingContext2D, cx: number, cy: number, color: string, fill: string) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = fill;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.35;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-6, 3);
  ctx.lineTo(-7.2, -3.5);
  ctx.lineTo(-2.8, 0);
  ctx.lineTo(0, -4.8);
  ctx.lineTo(2.8, 0);
  ctx.lineTo(7.2, -3.5);
  ctx.lineTo(6, 3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawTeamDemarcation(
  ctx: CanvasRenderingContext2D,
  worldW: number,
  worldH: number,
  split: TeamSplitMeta,
  colors: ThemeColors,
  teamAName: string,
  teamBName: string,
) {
  const drawZoneHeader = (
    x: number,
    y: number,
    w: number,
    h: number,
    teamColor: string,
    teamSoft: string,
    letter: 'A' | 'B',
    title: string,
    count: number,
    repName: string | null,
  ) => {
    ctx.save();
    ctx.globalAlpha = 0.86;
    ctx.fillStyle = colors.surface;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = teamSoft;
    ctx.fillRect(x, y, w, h);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + h - 0.5);
    ctx.lineTo(x + w, y + h - 0.5);
    ctx.stroke();

    ctx.fillStyle = teamColor;
    ctx.fillRect(x, y, w, 2.5);

    const badgeR = 8.5;
    const badgeCx = x + 18;
    const cy = y + h / 2;
    ctx.fillStyle = teamSoft;
    ctx.beginPath();
    ctx.arc(badgeCx, cy, badgeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = teamColor;
    ctx.font = `700 10px ${LABEL_FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, badgeCx, cy + 0.5);

    let rightReserve = 12;
    if (repName) {
      ctx.font = `600 10.5px ${LABEL_FONT_FAMILY}`;
      const repLabel = fitText(ctx, `★ ${repName}`, Math.min(92, w * 0.34));
      const repW = ctx.measureText(repLabel).width;
      ctx.fillStyle = teamColor;
      ctx.textAlign = 'right';
      ctx.fillText(repLabel, x + w - 12, cy + 0.5);
      rightReserve = repW + 22;
    }

    const titleStart = badgeCx + badgeR + 8;
    const maxTitleW = Math.max(40, w - (titleStart - x) - rightReserve);
    ctx.font = `700 12px ${LABEL_FONT_FAMILY}`;
    const labelText = fitText(ctx, `${title} · ${count}`, maxTitleW);
    ctx.fillStyle = colors.text;
    ctx.textAlign = 'left';
    ctx.fillText(labelText, titleStart, cy + 0.5);
    ctx.restore();
  };

  if (split.axis === 'vertical') {
    const splitX = split.splitPos;
    const hh = split.headerH;

    // Subtle distinct architectural team zone washes
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = colors.teamASoft;
    ctx.fillRect(0, hh, splitX, worldH - hh);
    ctx.globalAlpha = 0.32;
    ctx.fillStyle = colors.teamBSoft;
    ctx.fillRect(splitX, hh, worldW - splitX, worldH - hh);
    ctx.restore();

    drawZoneHeader(0, 0, splitX, hh, colors.teamA, colors.teamASoft, 'A', teamAName, split.countA, split.repAName);
    drawZoneHeader(splitX, 0, worldW - splitX, hh, colors.teamB, colors.teamBSoft, 'B', teamBName, split.countB, split.repBName);

    // Crisp vertical demarcation line
    ctx.save();
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(splitX, 0);
    ctx.lineTo(splitX, hh);
    ctx.stroke();

    ctx.strokeStyle = colors.textFaint;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(splitX, hh + 8);
    ctx.lineTo(splitX, worldH - 10);
    ctx.stroke();
    ctx.restore();

    // Clean VS center badge
    const vsY = hh + (worldH - hh) / 2;
    ctx.save();
    ctx.fillStyle = colors.surface;
    ctx.strokeStyle = colors.border;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(splitX, vsY, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = colors.textMuted;
    ctx.font = `700 9.5px ${LABEL_FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VS', splitX, vsY + 0.5);
    ctx.restore();

    // Empty-side quiet prompts
    ctx.save();
    ctx.font = `500 12px ${LABEL_FONT_FAMILY}`;
    ctx.fillStyle = colors.textFaint;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (split.countA === 0) {
      ctx.fillText('Waiting for players…', splitX / 2, vsY);
    }
    if (split.countB === 0) {
      ctx.fillText('Waiting for players…', splitX + (worldW - splitX) / 2, vsY);
    }
    ctx.restore();
    return;
  }

  // Horizontal (top / bottom) split
  const splitY = split.splitPos;
  const hh = split.headerH;

  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = colors.teamASoft;
  ctx.fillRect(0, hh, worldW, splitY - hh);
  ctx.globalAlpha = 0.32;
  ctx.fillStyle = colors.teamBSoft;
  ctx.fillRect(0, splitY + hh, worldW, worldH - splitY - hh);
  ctx.restore();

  drawZoneHeader(0, 0, worldW, hh, colors.teamA, colors.teamASoft, 'A', teamAName, split.countA, split.repAName);
  drawZoneHeader(0, splitY, worldW, hh, colors.teamB, colors.teamBSoft, 'B', teamBName, split.countB, split.repBName);

  // Crisp horizontal demarcation line between Team A top and Team B bottom
  ctx.save();
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, splitY);
  ctx.lineTo(worldW, splitY);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.font = `500 12px ${LABEL_FONT_FAMILY}`;
  ctx.fillStyle = colors.textFaint;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (split.countA === 0) {
    ctx.fillText('Waiting for players…', worldW / 2, hh + (splitY - hh) / 2);
  }
  if (split.countB === 0) {
    ctx.fillText('Waiting for players…', worldW / 2, splitY + hh + (worldH - splitY - hh) / 2);
  }
  ctx.restore();
}

function drawCharacterBody(
  ctx: CanvasRenderingContext2D,
  node: AvatarNode,
  colors: ThemeColors,
  playMode: PlayMode,
  isMe: boolean,
  isSelected: boolean,
  isHovered: boolean,
  timeSec: number,
) {
  const slot = getAvatarSlotPalette(node, colors, isMe, playMode);
  const ringAccent = playMode === 'team' ? slot.stroke : colors.accent;
  const topper = (node.seed >> 3) % 6;
  const expression = (node.seed >> 6) % 4;
  const hairTone = (node.seed >> 9) % 2 === 0 ? colors.text : colors.textMuted;

  const r = node.radius;
  const { cx, cy, bob, tilt } = getTokenMotion(node, timeSec);
  const inkWidth = Math.max(1.2, r * 0.085);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tilt);
  ctx.scale(node.scale, node.scale);
  if (!node.connected) {
    ctx.globalAlpha = 0.52;
  }

  // Soft ground shadow
  ctx.save();
  ctx.globalAlpha = node.connected ? 0.1 : 0.04;
  ctx.fillStyle = colors.text;
  ctx.beginPath();
  ctx.ellipse(0, r * 1.08 - bob * 0.35, r * 0.68, r * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Selection, hover, or (You) halo ring
  if (isMe || isSelected || isHovered) {
    ctx.save();
    ctx.strokeStyle = ringAccent;
    ctx.lineWidth = isSelected ? 2 : 1.5;
    ctx.setLineDash(isSelected || isHovered ? [] : [3.5, 3]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Circular medallion backdrop
  ctx.fillStyle = slot.fill;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // Clip portrait internals neatly inside medallion
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.96, 0, Math.PI * 2);
  ctx.clip();

  // Cozy sweater / shoulders arc at bottom of medallion
  ctx.fillStyle = slot.sweater;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.88, r * 0.72, r * 0.46, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle collar detail
  ctx.fillStyle = colors.surface;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.48, r * 0.22, r * 0.1, 0, 0, Math.PI);
  ctx.fill();

  // Character head
  const headR = r * 0.51;
  const headY = -r * 0.06;
  ctx.fillStyle = colors.surface;
  ctx.strokeStyle = colors.text;
  ctx.lineWidth = inkWidth;
  ctx.beginPath();
  ctx.arc(0, headY, headR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Subtle cheeks
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = colors.textFaint;
  ctx.beginPath();
  ctx.ellipse(-headR * 0.5, headY + headR * 0.22, headR * 0.16, headR * 0.1, 0, 0, Math.PI * 2);
  ctx.ellipse(headR * 0.5, headY + headR * 0.22, headR * 0.16, headR * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Facial expressions
  ctx.strokeStyle = colors.text;
  ctx.fillStyle = colors.text;
  ctx.lineWidth = Math.max(1.1, r * 0.07);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const eyeY = headY - headR * 0.04;
  const eyeX = headR * 0.34;

  if (expression === 0) {
    ctx.beginPath();
    ctx.arc(-eyeX, eyeY, Math.max(1.1, headR * 0.1), 0, Math.PI * 2);
    ctx.arc(eyeX, eyeY, Math.max(1.1, headR * 0.1), 0, Math.PI * 2);
    ctx.fill();
  } else if (expression === 1) {
    ctx.beginPath();
    ctx.arc(-eyeX, eyeY + headR * 0.06, headR * 0.14, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(eyeX, eyeY + headR * 0.06, headR * 0.14, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  } else if (expression === 2) {
    ctx.beginPath();
    ctx.arc(-eyeX, eyeY, Math.max(1.1, headR * 0.1), 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(eyeX, eyeY + headR * 0.06, headR * 0.14, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(-eyeX, eyeY, headR * 0.21, 0, Math.PI * 2);
    ctx.moveTo(-eyeX + headR * 0.21, eyeY);
    ctx.lineTo(eyeX - headR * 0.21, eyeY);
    ctx.moveTo(eyeX + headR * 0.21, eyeY);
    ctx.arc(eyeX, eyeY, headR * 0.21, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-eyeX, eyeY, Math.max(0.9, headR * 0.07), 0, Math.PI * 2);
    ctx.arc(eyeX, eyeY, Math.max(0.9, headR * 0.07), 0, Math.PI * 2);
    ctx.fill();
  }

  // Gentle smile
  ctx.beginPath();
  ctx.arc(0, headY + headR * 0.22, headR * 0.19, 0.18 * Math.PI, 0.82 * Math.PI, false);
  ctx.stroke();

  // Inner hairlines / fringe
  ctx.fillStyle = hairTone;
  ctx.strokeStyle = colors.text;
  ctx.lineWidth = Math.max(1.1, r * 0.065);
  if (topper === 0) {
    ctx.beginPath();
    ctx.arc(-headR * 0.45, headY - headR * 0.72, headR * 0.36, 0, Math.PI * 2);
    ctx.arc(0, headY - headR * 0.88, headR * 0.4, 0, Math.PI * 2);
    ctx.arc(headR * 0.45, headY - headR * 0.72, headR * 0.36, 0, Math.PI * 2);
    ctx.fill();
  } else if (topper === 1) {
    ctx.beginPath();
    ctx.arc(0, headY - headR * 0.18, headR * 1.02, Math.PI * 1.05, Math.PI * 1.95);
    ctx.quadraticCurveTo(headR * 0.1, headY - headR * 0.35, -headR * 0.88, headY - headR * 0.15);
    ctx.closePath();
    ctx.fill();
  } else if (topper === 4) {
    ctx.beginPath();
    ctx.arc(0, headY - headR * 0.15, headR * 1.0, Math.PI * 1.08, Math.PI * 1.92);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore(); // end inner clip

  // Crisp outer medallion ring
  ctx.strokeStyle = isMe || isSelected ? ringAccent : slot.stroke;
  ctx.lineWidth = Math.max(1.4, r * 0.095);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  // Accessories peeking neatly above rim
  ctx.strokeStyle = colors.text;
  ctx.lineWidth = Math.max(1.1, r * 0.075);
  if (topper === 2) {
    ctx.fillStyle = slot.sweater;
    ctx.beginPath();
    ctx.arc(0, -r * 0.56, r * 0.42, Math.PI, 0, false);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = colors.surface;
    ctx.beginPath();
    ctx.arc(0, -r * 1.03, r * 0.11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (topper === 3) {
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.82);
    ctx.lineTo(0, -r * 1.12);
    ctx.stroke();
    ctx.fillStyle = colors.surface2;
    ctx.beginPath();
    ctx.ellipse(r * 0.16, -r * 1.12, r * 0.17, r * 0.09, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (topper === 5) {
    ctx.fillStyle = slot.fill;
    ctx.beginPath();
    ctx.moveTo(-r * 0.58, -r * 0.72);
    ctx.lineTo(-r * 0.42, -r * 1.08);
    ctx.lineTo(-r * 0.18, -r * 0.86);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(r * 0.58, -r * 0.72);
    ctx.lineTo(r * 0.42, -r * 1.08);
    ctx.lineTo(r * 0.18, -r * 0.86);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Elected team rep crown emblem neatly above the medallion
  if (node.isTeamRep) {
    const crownY = topper === 2 || topper === 3 || topper === 5 ? -r * 1.4 : -r * 1.24;
    drawRepCrown(ctx, 0, crownY, slot.stroke, slot.fill);
  }

  ctx.restore();
}

function drawCharacterLabel(
  ctx: CanvasRenderingContext2D,
  node: AvatarNode,
  colors: ThemeColors,
  playMode: PlayMode,
  isMe: boolean,
  isSelected: boolean,
  isHovered: boolean,
  timeSec: number,
) {
  const r = node.radius;
  const { cx, cy } = getTokenMotion(node, timeSec);
  const slot = getAvatarSlotPalette(node, colors, isMe, playMode);
  const labelAccent = playMode === 'team' ? slot.stroke : colors.accent;
  const isSpotlit = isSelected || isHovered;
  const isAccent = isMe || isSelected;
  const fontSize = isSpotlit ? LABEL_SPOTLIT_FONT_SIZE : LABEL_FONT_SIZE;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(node.scale, node.scale);
  if (!node.connected && !isSpotlit) {
    ctx.globalAlpha = 0.6;
  }

  ctx.font = `700 ${fontSize}px ${LABEL_FONT_FAMILY}`;
  const maxTextW = isSpotlit ? LABEL_SPOTLIT_MAX_TEXT_W : LABEL_MAX_TEXT_W;
  const displayLabel = isMe
    ? formatYouLabel(ctx, node.name, maxTextW)
    : fitText(ctx, node.name, maxTextW);

  const textWidth = ctx.measureText(displayLabel).width;
  const plateW = textWidth + LABEL_PAD_H;
  const plateH = fontSize + 7;
  const plateX = -plateW / 2;
  const plateY = r * 1.16 + 3;

  if (isSpotlit) {
    ctx.shadowColor = 'rgba(26, 23, 19, 0.14)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
  }

  ctx.fillStyle = isAccent ? labelAccent : colors.surface;
  ctx.strokeStyle = isAccent || isHovered ? labelAccent : playMode === 'team' ? slot.fill : colors.border;
  ctx.lineWidth = isSpotlit || isMe ? 1.35 : 1;
  roundRectPath(ctx, plateX, plateY, plateW, plateH, 6);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.stroke();

  ctx.fillStyle = isAccent ? colors.onAccent : colors.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(displayLabel, 0, plateY + plateH / 2 + 0.4);

  ctx.restore();
}

const LIST_BADGE_STYLES = [
  'opt-badge-0',
  'opt-badge-1',
  'team-badge-a',
  'team-badge-b',
] as const;

function getPlayerInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function LobbyCanvas({
  players,
  myPlayerId,
  playMode = 'individual',
  teamAName,
  teamBName,
  canKick = false,
  onKickPlayer,
  onSwapPlayerTeam,
  onSetTeamRep,
  activeCheers,
  heightClassName = 'h-[240px] sm:h-[310px]',
  subtitle,
}: LobbyCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nodesRef = useRef<Map<string, AvatarNode>>(new Map());
  const sizeRef = useRef<{ w: number; h: number }>({ w: 640, h: 300 });
  const worldRef = useRef<{ w: number; h: number; overflows: boolean; teamSplit: TeamSplitMeta | null }>({
    w: 640,
    h: 300,
    overflows: false,
    teamSplit: null,
  });
  const layoutSigRef = useRef<string>('');
  const cameraRef = useRef<CameraState>({
    x: 320,
    y: 150,
    zoom: 1,
    targetX: 320,
    targetY: 150,
    targetZoom: 1,
    userMoved: false,
  });
  const playersRef = useRef<LobbyAvatarPlayer[]>(players);
  const playModeRef = useRef<PlayMode>(playMode);
  const teamNamesRef = useRef<{ a: string; b: string }>({
    a: teamAName || 'Team 1',
    b: teamBName || 'Team 2',
  });
  const prevOverflowRef = useRef<boolean>(false);
  const selectedIdRef = useRef<string | null>(null);
  const hoveredIdRef = useRef<string | null>(null);
  const myPlayerIdRef = useRef<string | undefined>(myPlayerId);
  const activeCheersRef = useRef<Record<string, ActiveCheerBurst>>(activeCheers ?? {});
  const seenCheerAtRef = useRef<Record<string, number>>({});
  const sparklesRef = useRef<SparkleParticle[]>([]);
  const ripplesRef = useRef<TapRipple[]>([]);

  // Active pointer tracking for 1-finger pan, tap vs drag, and 2-finger pinch zoom
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStateRef = useRef<{
    isDragging: boolean;
    hasDragged: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    pinchDist: number | null;
  }>({
    isDragging: false,
    hasDragged: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    pinchDist: null,
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmKick, setConfirmKick] = useState(false);
  const [zoomPct, setZoomPct] = useState(100);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [viewMode, setViewMode] = useState<'avatars' | 'list'>('avatars');
  const [isHoveringNode, setIsHoveringNode] = useState(false);

  playersRef.current = players;
  playModeRef.current = playMode;
  teamNamesRef.current = {
    a: teamAName || 'Team 1',
    b: teamBName || 'Team 2',
  };
  selectedIdRef.current = selectedId;
  myPlayerIdRef.current = myPlayerId;
  activeCheersRef.current = activeCheers ?? {};

  useEffect(() => {
    if (!activeCheers) return;
    for (const [playerId, burst] of Object.entries(activeCheers)) {
      if ((seenCheerAtRef.current[playerId] ?? 0) < burst.lastCheerAt) {
        seenCheerAtRef.current[playerId] = burst.lastCheerAt;
        const node = nodesRef.current.get(playerId);
        if (node) {
          node.hopVel = -140;
          node.hopOffset = -2;
          node.scale = 1.14;
        }
      }
    }
  }, [activeCheers]);

  useEffect(() => {
    if (selectedId && !players.some((p) => p.id === selectedId)) {
      setSelectedId(null);
      setConfirmKick(false);
    }
    if (players.length === 0 && viewMode !== 'avatars') {
      setViewMode('avatars');
    }
  }, [players, selectedId, viewMode]);

  const getFitZoom = (viewW: number, viewH: number, worldW: number, worldH: number) => {
    if (worldW <= viewW + 1 && worldH <= viewH + 1) return 1;
    const raw = Math.min(1, (viewW - 4) / Math.max(1, worldW), (viewH - 4) / Math.max(1, worldH));
    return Math.max(0.28, Math.min(1, raw));
  };

  const clampCamera = (cam: CameraState, worldW: number, worldH: number, viewW: number, viewH: number) => {
    const fitZ = getFitZoom(viewW, viewH, worldW, worldH);
    const minZ = Math.min(fitZ, Math.max(0.25, fitZ * 0.85));
    cam.targetZoom = Math.max(minZ, Math.min(2.4, cam.targetZoom));
    const halfVisibleW = viewW / (2 * cam.targetZoom);
    const halfVisibleH = viewH / (2 * cam.targetZoom);
    const maxOffsetX = Math.max(0, worldW / 2 - halfVisibleW + 24);
    const maxOffsetY = Math.max(0, worldH / 2 - halfVisibleH + 24);
    cam.targetX = Math.max(worldW / 2 - maxOffsetX, Math.min(worldW / 2 + maxOffsetX, cam.targetX));
    cam.targetY = Math.max(worldH / 2 - maxOffsetY, Math.min(worldH / 2 + maxOffsetY, cam.targetY));
  };

  const applyZoom = (factor: number, anchorScreenX?: number, anchorScreenY?: number) => {
    const { w, h } = sizeRef.current;
    const { w: worldW, h: worldH } = worldRef.current;
    const cam = cameraRef.current;
    const oldZoom = cam.targetZoom;
    const fitZ = getFitZoom(w, h, worldW, worldH);
    const minZ = Math.min(fitZ, Math.max(0.25, fitZ * 0.85));
    const nextZoom = Math.max(minZ, Math.min(2.4, oldZoom * factor));

    if (anchorScreenX !== undefined && anchorScreenY !== undefined) {
      const worldUnderX = cam.targetX + (anchorScreenX - w / 2) / oldZoom;
      const worldUnderY = cam.targetY + (anchorScreenY - h / 2) / oldZoom;
      cam.targetX = worldUnderX - (anchorScreenX - w / 2) / nextZoom;
      cam.targetY = worldUnderY - (anchorScreenY - h / 2) / nextZoom;
    }

    cam.targetZoom = nextZoom;
    cam.userMoved = true;
    clampCamera(cam, worldW, worldH, w, h);
    setZoomPct(Math.round(cam.targetZoom * 100));
  };

  const handleFitView = () => {
    const { w, h } = sizeRef.current;
    const { w: worldW, h: worldH } = worldRef.current;
    const cam = cameraRef.current;
    const fitZ = getFitZoom(w, h, worldW, worldH);
    cam.targetX = worldW / 2;
    cam.targetY = worldH / 2;
    cam.targetZoom = fitZ;
    cam.userMoved = false;
    setZoomPct(Math.round(fitZ * 100));
  };

  useEffect(() => {
    if (viewMode !== 'avatars') return;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    layoutSigRef.current = '';
    let animId = 0;
    let lastTime = performance.now();
    const reduceMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const darkModeQuery = window.matchMedia('(prefers-color-scheme: dark)');

    let colors = readThemeColors(container);
    const refreshColors = () => {
      colors = readThemeColors(container);
    };

    let disposed = false;
    document.fonts?.ready.then(() => {
      if (!disposed) {
        layoutSigRef.current = '';
      }
    });

    let lastMode = playModeRef.current;

    const syncNodes = (viewW: number, viewH: number, force = false) => {
      const list = playersRef.current;
      const mode = playModeRef.current;
      const meId = myPlayerIdRef.current ?? '';
      const sig = `${mode}|${viewW}x${viewH}|${meId}|${list.map((p) => `${p.id}:${p.name}:${p.connected ? 1 : 0}:${p.team ?? ''}:${p.isTeamRep ? 1 : 0}`).join(',')}`;
      if (!force && sig === layoutSigRef.current) return;
      layoutSigRef.current = sig;

      const modeChanged = lastMode !== mode;
      lastMode = mode;

      const measureCtx = canvas.getContext('2d');
      const { worldW, worldH, radius, overflows, seatsById, teamSplit } = computeScatterLayout(
        list,
        myPlayerIdRef.current,
        mode,
        viewW,
        viewH,
        measureCtx,
      );

      const prevWorld = worldRef.current;
      worldRef.current = { w: worldW, h: worldH, overflows, teamSplit };

      const overflowChanged = prevOverflowRef.current !== overflows;
      if (overflowChanged) {
        prevOverflowRef.current = overflows;
        setIsOverflowing(overflows);
      }

      if (
        force ||
        modeChanged ||
        overflowChanged ||
        (!cameraRef.current.userMoved &&
          (Math.abs(prevWorld.w - worldW) > 2 || Math.abs(prevWorld.h - worldH) > 2))
      ) {
        const fitZ = getFitZoom(viewW, viewH, worldW, worldH);
        const cam = cameraRef.current;
        if (modeChanged || (!overflows && overflowChanged)) {
          cam.userMoved = false;
        }
        if (!cam.userMoved) {
          cam.targetX = worldW / 2;
          cam.targetY = worldH / 2;
          cam.targetZoom = fitZ;
          if (modeChanged || Math.abs(prevWorld.w - worldW) > 150) {
            cam.x = worldW / 2;
            cam.y = worldH / 2;
          }
          setZoomPct(Math.round(fitZ * 100));
        }
      }

      const nextMap = new Map<string, AvatarNode>();
      list.forEach((p) => {
        const seat = seatsById.get(p.id);
        if (!seat) return;
        const existing = nodesRef.current.get(p.id);

        if (existing) {
          existing.name = p.name;
          existing.connected = p.connected;
          existing.team = p.team ?? null;
          existing.isTeamRep = Boolean(p.isTeamRep);
          existing.radius = radius;
          existing.labelHalfW = seat.labelHalfW;
          existing.targetX = seat.x;
          existing.targetY = seat.y;
          nextMap.set(p.id, existing);
        } else {
          nextMap.set(p.id, {
            id: p.id,
            name: p.name,
            connected: p.connected,
            team: p.team ?? null,
            isTeamRep: Boolean(p.isTeamRep),
            x: seat.x,
            y: seat.y,
            targetX: seat.x,
            targetY: seat.y,
            radius,
            labelHalfW: seat.labelHalfW,
            phase: (seat.seed % 628) / 100,
            bobSpeed: 1.12 + (seat.seed % 10) / 18,
            scale: reduceMotionQuery.matches ? 1 : 0.25,
            hopOffset: 0,
            hopVel: 0,
            seed: seat.seed,
          });
        }
      });
      nodesRef.current = nextMap;
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(180, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      sizeRef.current = { w, h };
      syncNodes(w, h, true);
      if (!cameraRef.current.userMoved) {
        const { w: worldW, h: worldH } = worldRef.current;
        const fitZ = getFitZoom(w, h, worldW, worldH);
        cameraRef.current.x = worldW / 2;
        cameraRef.current.y = worldH / 2;
        cameraRef.current.zoom = fitZ;
        cameraRef.current.targetX = worldW / 2;
        cameraRef.current.targetY = worldH / 2;
        cameraRef.current.targetZoom = fitZ;
        setZoomPct(Math.round(fitZ * 100));
      }
    };

    const handleWheel = (e: WheelEvent) => {
      const cam = cameraRef.current;
      const isZoomedOrCrowded = worldRef.current.overflows || Math.abs(cam.targetZoom - 1) > 0.03;
      if (!isZoomedOrCrowded && !e.ctrlKey) return;

      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const ax = e.clientX - rect.left;
      const ay = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      applyZoom(factor, ax, ay);
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    darkModeQuery.addEventListener?.('change', refreshColors);
    resize();

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const { w, h } = sizeRef.current;
      syncNodes(w, h);
      const nodes = Array.from(nodesRef.current.values());
      const reducedMotion = reduceMotionQuery.matches;
      const cam = cameraRef.current;

      // Smooth camera interpolation
      const camLerp = reducedMotion ? 1 : Math.min(1, dt * 12);
      cam.x += (cam.targetX - cam.x) * camLerp;
      cam.y += (cam.targetY - cam.y) * camLerp;
      cam.zoom += (cam.targetZoom - cam.zoom) * camLerp;

      for (const n of nodes) {
        if (n.scale < 1) {
          n.scale = reducedMotion ? 1 : Math.min(1, n.scale + dt * 4.5);
        } else if (n.scale > 1) {
          n.scale = reducedMotion ? 1 : Math.max(1, n.scale - dt * 1.6);
        }
        // Calm glide to assigned seat when layout adapts
        const posLerp = reducedMotion ? 1 : Math.min(1, dt * 7);
        n.x += (n.targetX - n.x) * posLerp;
        n.y += (n.targetY - n.y) * posLerp;

        if (n.hopOffset !== 0 || n.hopVel !== 0) {
          n.hopVel += 640 * dt;
          n.hopOffset += n.hopVel * dt;
          if (n.hopOffset >= 0) {
            n.hopOffset = 0;
            n.hopVel = 0;
          }
        }
      }

      // Advance playful tap sparkles & empty-space ripples
      sparklesRef.current = sparklesRef.current.filter((s) => {
        s.life += dt;
        s.vy += 120 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        return s.life < s.maxLife;
      });

      ripplesRef.current = ripplesRef.current.filter((rp) => {
        rp.life += dt;
        return rp.life < rp.maxLife;
      });

      // Render frame
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, w, h);

        // Flat warm surface backdrop (zero gradients per Design System v2)
        ctx.fillStyle = colors.surface;
        ctx.fillRect(0, 0, w, h);

        // Infinite panning & zooming tabletop dot grid
        ctx.save();
        const gridStep = 28 * cam.zoom;
        if (gridStep >= 8) {
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = colors.border;
          const originScreenX = w / 2 - cam.x * cam.zoom;
          const originScreenY = h / 2 - cam.y * cam.zoom;
          const startX = ((originScreenX % gridStep) + gridStep) % gridStep;
          const startY = ((originScreenY % gridStep) + gridStep) % gridStep;
          const dotR = Math.max(0.75, 1.0 * Math.min(1.2, cam.zoom));
          for (let gx = startX; gx < w; gx += gridStep) {
            for (let gy = startY; gy < h; gy += gridStep) {
              ctx.beginPath();
              ctx.arc(gx, gy, dotR, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        ctx.restore();

        // World-space camera transform for tokens
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.scale(cam.zoom, cam.zoom);
        ctx.translate(-cam.x, -cam.y);

        const timeSec = reducedMotion ? 0 : now / 1000;
        const { w: worldW, h: worldH, teamSplit } = worldRef.current;
        const mode = playModeRef.current;

        if (mode === 'team' && teamSplit) {
          drawTeamDemarcation(
            ctx,
            worldW,
            worldH,
            teamSplit,
            colors,
            teamNamesRef.current.a,
            teamNamesRef.current.b,
          );
        }

        // Playful low-opacity floating tabletop motifs across world space
        const motifColors = [colors.textFaint, colors.textMuted, colors.border];
        const motifCount = Math.min(28, Math.max(9, Math.round((worldW * worldH) / 28000)));
        const minMotifY = mode === 'team' && teamSplit ? teamSplit.headerH + 14 : 40;
        for (let i = 0; i < motifCount; i++) {
          const mx = ((i * 197 + 64) % Math.max(120, worldW - 80)) + 40;
          const myBase = ((i * 131 + 52) % Math.max(80, worldH - minMotifY - 24)) + minMotifY;
          const my = myBase + Math.sin(timeSec * 0.55 + i * 1.4) * 5;
          if (mode === 'team' && teamSplit?.axis === 'horizontal' && Math.abs(my - teamSplit.splitPos) < 28) {
            continue;
          }
          ctx.save();
          ctx.globalAlpha = mode === 'team' ? 0.16 : 0.24;
          ctx.strokeStyle = motifColors[i % motifColors.length];
          ctx.fillStyle = motifColors[i % motifColors.length];
          ctx.lineWidth = 1.4;
          if (i % 4 === 0) {
            ctx.beginPath();
            ctx.arc(mx, my, 4.5, 0, Math.PI * 2);
            ctx.stroke();
          } else if (i % 4 === 1) {
            ctx.translate(mx, my);
            ctx.rotate(timeSec * 0.25 + i);
            ctx.beginPath();
            ctx.moveTo(-4, 0);
            ctx.lineTo(4, 0);
            ctx.moveTo(0, -4);
            ctx.lineTo(0, 4);
            ctx.stroke();
          } else if (i % 4 === 2) {
            ctx.translate(mx, my);
            ctx.rotate(0.6 + i);
            roundRectPath(ctx, -4.5, -1.5, 9, 3, 2);
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.arc(mx, my, 2.3, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // Empty-space tap ripples
        for (const rp of ripplesRef.current) {
          const t = rp.life / rp.maxLife;
          ctx.save();
          ctx.globalAlpha = (1 - t) * 0.35;
          ctx.strokeStyle = colors.accent;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(rp.x, rp.y, 6 + t * 24, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Semantic zoom: keep every player's name readable whenever tokens aren't tiny dots
        const showAllLabels = nodes.length <= 24 || cam.zoom >= 0.48;

        const regularNodes: AvatarNode[] = [];
        const spotlitNodes: AvatarNode[] = [];
        for (const n of nodes) {
          if (n.id === selectedIdRef.current || n.id === hoveredIdRef.current) {
            spotlitNodes.push(n);
          } else {
            regularNodes.push(n);
          }
        }
        regularNodes.sort((a, b) => a.y - b.y || a.x - b.x);

        // Pass 1: all avatar medallions
        for (const node of regularNodes) {
          drawCharacterBody(
            ctx,
            node,
            colors,
            mode,
            node.id === myPlayerIdRef.current,
            false,
            false,
            timeSec,
          );
        }

        // Pass 2: crisp unrotated nameplates drawn above bodies so no avatar covers a name
        for (const node of regularNodes) {
          const isMe = node.id === myPlayerIdRef.current;
          if (showAllLabels || isMe) {
            drawCharacterLabel(
              ctx,
              node,
              colors,
              mode,
              isMe,
              false,
              false,
              timeSec,
            );
          }
        }

        // Pass 3: hovered or tapped player on top with full untruncated name
        for (const node of spotlitNodes) {
          const isMe = node.id === myPlayerIdRef.current;
          const isSelected = node.id === selectedIdRef.current;
          const isHovered = node.id === hoveredIdRef.current;
          drawCharacterBody(ctx, node, colors, mode, isMe, isSelected, isHovered, timeSec);
          drawCharacterLabel(ctx, node, colors, mode, isMe, isSelected, isHovered, timeSec);
        }

        // Pass 4: live ephemeral 👏 cheer callouts above cheered avatars
        const nowMs = Date.now();
        for (const node of nodes) {
          const burst = activeCheersRef.current[node.id];
          if (!burst || burst.expiresAt <= nowMs) continue;
          const { cx, cy } = getTokenMotion(node, timeSec);
          const age = Math.max(0, (nowMs - burst.lastCheerAt) / 1000);
          const lift = Math.min(7, age * 10);
          const cheerText =
            burst.count > 1 ? `👏 ${burst.lastSpectator} ×${burst.count}` : `👏 ${burst.lastSpectator}`;
          ctx.save();
          ctx.font = `700 10px ${LABEL_FONT_FAMILY}`;
          const tw = ctx.measureText(cheerText).width;
          const bw = tw + 12;
          const bh = 18;
          const bx = cx - bw / 2;
          const by = cy - node.radius * 1.4 - bh - lift;
          ctx.fillStyle = colors.accentSoft;
          ctx.strokeStyle = colors.accent;
          ctx.lineWidth = 1;
          roundRectPath(ctx, bx, by, bw, bh, 8);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = colors.accent;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(cheerText, cx, by + bh / 2 + 0.3);
          ctx.restore();
        }

        // Cheerful tap sparkles
        for (const s of sparklesRef.current) {
          const t = s.life / s.maxLife;
          ctx.save();
          ctx.globalAlpha = (1 - t) * 0.9;
          ctx.fillStyle = motifColors[s.colorIndex % motifColors.length];
          ctx.translate(s.x, s.y);
          if (s.shape % 2 === 0) {
            ctx.beginPath();
            ctx.arc(0, 0, s.size * (1 - t * 0.4), 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.rotate(t * 4);
            const half = s.size * (1 - t * 0.3);
            ctx.fillRect(-half, -half, half * 2, half * 2);
          }
          ctx.restore();
        }

        ctx.restore(); // end camera transform
        ctx.restore();
      }

      animId = requestAnimationFrame(step);
    };

    animId = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(animId);
      canvas.removeEventListener('wheel', handleWheel);
      ro.disconnect();
      disposed = true;
      darkModeQuery.removeEventListener?.('change', refreshColors);
    };
  }, [viewMode]);

  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { wx: 0, wy: 0, sx: 0, sy: 0 };
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const { w, h } = sizeRef.current;
    const cam = cameraRef.current;
    return {
      wx: cam.x + (sx - w / 2) / cam.zoom,
      wy: cam.y + (sy - h / 2) / cam.zoom,
      sx,
      sy,
    };
  };

  const findHitNode = (clientX: number, clientY: number): AvatarNode | null => {
    const { wx, wy } = screenToWorld(clientX, clientY);

    let hit: AvatarNode | null = null;
    let bestDist = Infinity;
    for (const node of nodesRef.current.values()) {
      const r = node.radius;
      const inCircle = Math.hypot(wx - node.x, wy - node.y) <= r * 1.45;
      const inLabel =
        Math.abs(wx - node.x) <= node.labelHalfW + 4 &&
        wy >= node.y + r * 0.9 &&
        wy <= node.y + r * 1.16 + 24;
      if (inCircle || inLabel) {
        const dist = Math.hypot(wx - node.x, wy - (node.y + r * 0.35));
        if (dist < bestDist) {
          bestDist = dist;
          hit = node;
        }
      }
    }
    return hit;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const ds = dragStateRef.current;
    if (pointersRef.current.size === 1) {
      ds.isDragging = true;
      ds.hasDragged = false;
      ds.startX = e.clientX;
      ds.startY = e.clientY;
      ds.lastX = e.clientX;
      ds.lastY = e.clientY;
      ds.pinchDist = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      ds.pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      ds.hasDragged = true;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    const ds = dragStateRef.current;
    if (pointersRef.current.size === 2 && ds.pinchDist !== null) {
      const pts = Array.from(pointersRef.current.values());
      const nextDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (nextDist > 4 && ds.pinchDist > 4) {
        const midClientX = (pts[0].x + pts[1].x) / 2;
        const midClientY = (pts[0].y + pts[1].y) / 2;
        const canvas = canvasRef.current;
        const rect = canvas?.getBoundingClientRect();
        if (rect) {
          applyZoom(nextDist / ds.pinchDist, midClientX - rect.left, midClientY - rect.top);
        }
      }
      ds.pinchDist = nextDist;
      return;
    }

    if (ds.isDragging && pointersRef.current.size === 1) {
      const dx = e.clientX - ds.lastX;
      const dy = e.clientY - ds.lastY;
      ds.lastX = e.clientX;
      ds.lastY = e.clientY;

      if (!ds.hasDragged && Math.hypot(e.clientX - ds.startX, e.clientY - ds.startY) > 6) {
        ds.hasDragged = true;
      }

      if (ds.hasDragged) {
        const cam = cameraRef.current;
        const canPan = worldRef.current.overflows || Math.abs(cam.targetZoom - 1) > 0.02;
        if (!canPan) return;
        cam.targetX -= dx / cam.targetZoom;
        cam.targetY -= dy / cam.targetZoom;
        cam.x = cam.targetX;
        cam.y = cam.targetY;
        cam.userMoved = true;
        clampCamera(cam, worldRef.current.w, worldRef.current.h, sizeRef.current.w, sizeRef.current.h);
        return;
      }
    }

    const hit = findHitNode(e.clientX, e.clientY);
    const nextHover = hit ? hit.id : null;
    if (hoveredIdRef.current !== nextHover) {
      hoveredIdRef.current = nextHover;
      setIsHoveringNode(nextHover !== null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    const ds = dragStateRef.current;

    if (pointersRef.current.size === 0) {
      if (ds.isDragging && !ds.hasDragged) {
        const hit = findHitNode(e.clientX, e.clientY);
        if (hit) {
          hit.hopVel = -195;
          hit.hopOffset = -2;
          hit.scale = 1.16;

          // Friendly empathetic mini-hop on nearby avatars
          for (const other of nodesRef.current.values()) {
            if (other.id === hit.id) continue;
            const d = Math.hypot(other.x - hit.x, other.y - hit.y);
            if (d < 130 && other.hopOffset === 0) {
              other.hopVel = -68;
              other.hopOffset = -1;
            }
          }

          // Pop cheerful sparkles around tapped avatar
          for (let i = 0; i < 7; i++) {
            const angle = (Math.PI * 2 * i) / 7 + (Math.random() - 0.5) * 0.4;
            const speed = 36 + Math.random() * 44;
            sparklesRef.current.push({
              x: hit.x + Math.cos(angle) * hit.radius * 0.5,
              y: hit.y + Math.sin(angle) * hit.radius * 0.5,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed - 30,
              size: 2.2 + Math.random() * 1.4,
              life: 0,
              maxLife: 0.48 + Math.random() * 0.22,
              colorIndex: i,
              shape: i,
            });
          }

          setSelectedId((prev) => (prev === hit.id ? null : hit.id));
          setConfirmKick(false);
        } else {
          const { wx, wy } = screenToWorld(e.clientX, e.clientY);
          ripplesRef.current.push({ x: wx, y: wy, life: 0, maxLife: 0.45 });
          if (selectedId) {
            setSelectedId(null);
            setConfirmKick(false);
          }
        }
      }
      ds.isDragging = false;
      ds.hasDragged = false;
      ds.pinchDist = null;
    } else if (pointersRef.current.size === 1) {
      const remaining = Array.from(pointersRef.current.values())[0];
      ds.lastX = remaining.x;
      ds.lastY = remaining.y;
      ds.pinchDist = null;
    }
  };

  const handlePointerLeave = () => {
    hoveredIdRef.current = null;
    setIsHoveringNode(false);
  };

  const selectedPlayer = selectedId ? players.find((p) => p.id === selectedId) ?? null : null;
  const canPanOrZoom = isOverflowing || zoomPct !== 100;
  const activeViewMode = players.length === 0 ? 'avatars' : viewMode;
  const showToolbar =
    players.length > 0 && (players.length >= 4 || canPanOrZoom || activeViewMode === 'list');

  return (
    <div className="min-w-0 rounded-2xl border border-border bg-surface overflow-hidden">
      {showToolbar && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border bg-surface-2/40">
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-surface-2">
            <button
              type="button"
              onClick={() => setViewMode('avatars')}
              className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                activeViewMode === 'avatars'
                  ? 'bg-surface text-text shadow-xs'
                  : 'text-muted hover:text-text'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Avatars</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('list');
                setConfirmKick(false);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                activeViewMode === 'list'
                  ? 'bg-surface text-text shadow-xs'
                  : 'text-muted hover:text-text'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Names</span>
            </button>
          </div>

          {activeViewMode === 'avatars' && canPanOrZoom && (
            <div className="inline-flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => applyZoom(1 / 1.25)}
                aria-label="Zoom out"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-text hover:bg-surface-2 cursor-pointer transition-colors"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleFitView}
                title="Fit all players in view"
                className="px-2 h-7 rounded-lg font-mono text-[11px] font-bold text-muted hover:text-text hover:bg-surface-2 tabular-nums inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Maximize2 className="w-3 h-3" />
                <span>{zoomPct}%</span>
              </button>
              <button
                type="button"
                onClick={() => applyZoom(1.25)}
                aria-label="Zoom in"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-text hover:bg-surface-2 cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {activeViewMode === 'avatars' ? (
        <div
          ref={containerRef}
          className={`relative w-full ${heightClassName} bg-surface overflow-hidden select-none`}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={handlePointerLeave}
            className={`block w-full h-full ${
              isHoveringNode
                ? 'cursor-pointer'
                : canPanOrZoom
                  ? 'cursor-grab active:cursor-grabbing'
                  : 'cursor-default'
            } ${canPanOrZoom ? 'touch-none' : 'touch-pan-y'}`}
            aria-label={
              players.length === 0
                ? 'Waiting room canvas — no players yet'
                : `Waiting room canvas with ${players.length} ${players.length === 1 ? 'player' : 'players'}`
            }
          />

          {players.length === 0 && playMode !== 'team' && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
              <div className="max-w-sm space-y-1.5">
                <p className="font-display font-semibold text-lg text-text">
                  Waiting for players
                </p>
                <p className="text-sm text-muted">
                  {subtitle ?? 'Avatars pop in as everyone joins.'}
                </p>
              </div>
            </div>
          )}

          {selectedPlayer && (canKick || onSwapPlayerTeam || onSetTeamRep) && (
            <div className="absolute bottom-3 left-3 right-3 sm:left-auto sm:right-3 bg-surface rounded-2xl border border-border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-sm">
              <div className="flex items-center gap-2 min-w-0">
                {playMode === 'team' && selectedPlayer.team && (
                  <span
                    className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[10px] font-bold shrink-0 ${
                      selectedPlayer.team === 'A' ? 'team-badge-a' : 'team-badge-b'
                    }`}
                  >
                    {selectedPlayer.team}
                  </span>
                )}
                <span className="font-display font-bold text-sm text-text truncate min-w-0">
                  {selectedPlayer.name}
                </span>
                {selectedPlayer.isTeamRep && (
                  <span className="rounded bg-accent text-on-accent px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0">
                    Rep
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {playMode === 'team' &&
                  onSetTeamRep &&
                  selectedPlayer.team &&
                  !selectedPlayer.isTeamRep && (
                    <button
                      type="button"
                      onClick={() => {
                        onSetTeamRep(selectedPlayer.team!, selectedPlayer.id);
                        setConfirmKick(false);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-accent-soft text-accent text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Crown className="w-3.5 h-3.5" />
                      Set rep
                    </button>
                  )}
                {playMode === 'team' && onSwapPlayerTeam && (
                  <button
                    type="button"
                    onClick={() => {
                      onSwapPlayerTeam(selectedPlayer.id);
                      setConfirmKick(false);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-surface-2 text-text text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    Swap
                  </button>
                )}
                {canKick && onKickPlayer && (
                  confirmKick ? (
                    <button
                      type="button"
                      onClick={() => {
                        onKickPlayer(selectedPlayer.id);
                        setSelectedId(null);
                        setConfirmKick(false);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-danger text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      Confirm remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmKick(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-danger-soft text-danger text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(null);
                    setConfirmKick(false);
                  }}
                  aria-label="Close player selection"
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-surface-2 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className={`w-full ${heightClassName} overflow-y-auto p-3`}>
          {players.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-muted">
              Waiting for players…
            </div>
          ) : playMode === 'team' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(
                [
                  {
                    team: 'A' as const,
                    name: teamAName || 'Team 1',
                    badge: 'team-badge-a',
                    members: players.filter((p) => p.team === 'A'),
                  },
                  {
                    team: 'B' as const,
                    name: teamBName || 'Team 2',
                    badge: 'team-badge-b',
                    members: players.filter((p) => p.team === 'B'),
                  },
                ] as const
              ).map((group) => (
                <div key={group.team} className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 px-1">
                    <span
                      className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[10px] font-bold shrink-0 ${group.badge}`}
                    >
                      {group.team}
                    </span>
                    <span className="text-xs font-semibold text-text truncate">
                      {group.name} · {group.members.length}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {group.members.length === 0 ? (
                      <p className="text-xs text-faint px-2 py-2">Waiting for players…</p>
                    ) : (
                      group.members.map((p) => {
                        const isMe = p.id === myPlayerId;
                        const isConfirming = canKick && selectedId === p.id && confirmKick;
                        return (
                          <div
                            key={p.id}
                            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                              isMe ? 'border-accent/40 bg-accent-soft/25' : 'border-border bg-surface'
                            } ${p.connected ? '' : 'opacity-55'}`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-[10px] font-bold shrink-0 ${group.badge}`}
                                aria-hidden="true"
                              >
                                {getPlayerInitials(p.name)}
                              </span>
                              <span className="text-sm font-medium text-text truncate min-w-0">
                                {p.name}
                                {isMe && (
                                  <span className="ml-1.5 text-xs font-semibold text-accent">You</span>
                                )}
                              </span>
                              {p.isTeamRep && (
                                <span className="rounded bg-accent text-on-accent px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider shrink-0">
                                  Rep
                                </span>
                              )}
                              <CheerBadge burst={activeCheers?.[p.id]} />
                            </div>
                            {canKick && onKickPlayer && (
                              <div className="shrink-0 flex items-center gap-1">
                                {isConfirming ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onKickPlayer(p.id);
                                      setSelectedId(null);
                                      setConfirmKick(false);
                                    }}
                                    className="px-2 h-6 rounded-lg bg-danger text-white text-[11px] font-semibold cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedId(p.id);
                                      setConfirmKick(true);
                                    }}
                                    aria-label={`Remove ${p.name}`}
                                    className="w-7 h-7 rounded-lg flex items-center justify-center text-faint hover:text-danger cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {players.map((p) => {
                const isMe = p.id === myPlayerId;
                const seed = hashString(`${p.id}:${p.name}`);
                const badgeClass = isMe
                  ? LIST_BADGE_STYLES[0]
                  : LIST_BADGE_STYLES[seed % LIST_BADGE_STYLES.length];
                const isConfirming = canKick && selectedId === p.id && confirmKick;

                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border ${
                      isMe ? 'border-accent/40 bg-accent-soft/25' : 'border-border bg-surface'
                    } ${p.connected ? '' : 'opacity-55'}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-[11px] font-bold shrink-0 ${badgeClass}`}
                        aria-hidden="true"
                      >
                        {getPlayerInitials(p.name)}
                      </span>
                      <span className="text-sm font-medium text-text break-words min-w-0">
                        {p.name}
                        {isMe && (
                          <span className="ml-1.5 text-xs font-semibold text-accent">You</span>
                        )}
                        {!p.connected && (
                          <span className="ml-1.5 text-xs text-faint">away</span>
                        )}
                      </span>
                      <CheerBadge burst={activeCheers?.[p.id]} />
                    </div>

                    {canKick && onKickPlayer && (
                      <div className="shrink-0 flex items-center gap-1">
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                onKickPlayer(p.id);
                                setSelectedId(null);
                                setConfirmKick(false);
                              }}
                              className="px-2.5 h-7 rounded-lg bg-danger text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedId(null);
                                setConfirmKick(false);
                              }}
                              aria-label={`Cancel removing ${p.name}`}
                              className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:bg-surface-2 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(p.id);
                              setConfirmKick(true);
                            }}
                            aria-label={`Remove ${p.name}`}
                            title={`Remove ${p.name}`}
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-faint hover:text-danger hover:bg-danger-soft/50 cursor-pointer transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
