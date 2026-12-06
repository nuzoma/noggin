import type { LibraryPack } from '../shared/library';
import type { QuestionInput } from '../shared/types';

export const MIX_MIN_QUESTIONS = 10;
export const MIX_MAX_QUESTIONS = 50;

export interface MixEntry {
  packSlug: string;
  count: number;
}

export interface DrawnGroup {
  packSlug: string;
  packTitle: string;
  categoryName: string;
  poolSize: number;
  /** Indices into the pack's questions array in drawn order */
  indices: number[];
  /** Indices explicitly removed by the host in the current draw session */
  dismissed: number[];
}

export interface DrawnRoundState {
  mix: MixEntry[];
  groups: DrawnGroup[];
}

function fisherYates<T>(items: T[]): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Randomly draws `count` unique indices from `[0, poolSize)`.
 * Strongly prioritizes indices NOT in `avoid` so reshuffles deliver fresh questions
 * whenever the pool has room. If `count === poolSize` and `count >= 2`, guarantees
 * the returned order differs from `avoid` when provided.
 */
export function drawPoolIndices(
  poolSize: number,
  count: number,
  avoid: number[] = [],
): number[] {
  const safeCount = Math.max(0, Math.min(poolSize, Math.floor(count)));
  if (safeCount === 0) return [];

  const avoidSet = new Set(avoid);
  const fresh: number[] = [];
  const previous: number[] = [];

  for (let i = 0; i < poolSize; i += 1) {
    if (avoidSet.has(i)) {
      previous.push(i);
    } else {
      fresh.push(i);
    }
  }

  const shuffledFresh = fisherYates(fresh);
  if (shuffledFresh.length >= safeCount) {
    return shuffledFresh.slice(0, safeCount);
  }

  const neededFromPrev = safeCount - shuffledFresh.length;
  const shuffledPrev = fisherYates(previous).slice(0, neededFromPrev);
  const combined = fisherYates([...shuffledFresh, ...shuffledPrev]);

  // If drawing the entire pool on reshuffle, avoid returning the exact same sequence
  if (
    combined.length >= 2 &&
    avoid.length === combined.length &&
    combined.every((val, idx) => val === avoid[idx])
  ) {
    [combined[0], combined[1]] = [combined[1], combined[0]];
  }

  return combined;
}

/**
 * Computes the default initial question count when adding a pack to a mix.
 */
export function getDefaultPackCount(poolSize: number, remainingCapacity: number): number {
  if (poolSize <= 0 || remainingCapacity <= 0) return 0;
  return Math.min(poolSize, 5, remainingCapacity);
}

/**
 * Draws a full round from the host's mix entries.
 * When `previousGroups` is supplied (Reshuffle), prioritizes unseen indices per pack.
 */
export function buildDrawnRound(
  mix: MixEntry[],
  packsBySlug: Map<string, LibraryPack>,
  categoryNames: Map<string, string>,
  previousGroups?: DrawnGroup[],
): DrawnGroup[] {
  const prevBySlug = new Map<string, DrawnGroup>();
  if (previousGroups) {
    for (const g of previousGroups) {
      prevBySlug.set(g.packSlug, g);
    }
  }

  const groups: DrawnGroup[] = [];
  for (const entry of mix) {
    if (entry.count <= 0) continue;
    const pack = packsBySlug.get(entry.packSlug);
    if (!pack || pack.status !== 'live' || pack.questionCount === 0) continue;

    const prev = prevBySlug.get(entry.packSlug);
    const drawnIndices = drawPoolIndices(
      pack.questionCount,
      Math.min(entry.count, pack.questionCount),
      prev ? prev.indices : [],
    );

    if (drawnIndices.length === 0) continue;

    groups.push({
      packSlug: pack.slug,
      packTitle: pack.title,
      categoryName: categoryNames.get(pack.category) ?? pack.category,
      poolSize: pack.questionCount,
      indices: drawnIndices,
      dismissed: [],
    });
  }

  return groups;
}

export interface RemoveDrawnResult {
  groups: DrawnGroup[];
  mix: MixEntry[];
  status: 'swapped' | 'shrunk' | 'removed_pack';
  packTitle: string;
  nextPackCount: number;
}

/**
 * Removes one drawn question from a pack group and attempts to re-draw an unused
 * replacement from the same pool to preserve the pack's count.
 * If no unused questions remain in the pool, shrinks the pack count (and removes the
 * pack row when its last drawn question is removed).
 */
export function removeAndRedrawQuestion(
  groups: DrawnGroup[],
  mix: MixEntry[],
  packSlug: string,
  positionInGroup: number,
): RemoveDrawnResult {
  const target = groups.find((g) => g.packSlug === packSlug);
  if (!target || positionInGroup < 0 || positionInGroup >= target.indices.length) {
    return {
      groups,
      mix,
      status: 'shrunk',
      packTitle: target?.packTitle ?? '',
      nextPackCount: target?.indices.length ?? 0,
    };
  }

  const removedIdx = target.indices[positionInGroup];
  const nextDismissed = Array.from(new Set([...target.dismissed, removedIdx]));
  const activeSet = new Set(target.indices);
  const dismissedSet = new Set(nextDismissed);

  const candidates: number[] = [];
  for (let i = 0; i < target.poolSize; i += 1) {
    if (!activeSet.has(i) && !dismissedSet.has(i)) {
      candidates.push(i);
    }
  }

  if (candidates.length > 0) {
    const replacement = candidates[Math.floor(Math.random() * candidates.length)];
    const nextIndices = target.indices.slice();
    nextIndices[positionInGroup] = replacement;
    return {
      groups: groups.map((g) =>
        g.packSlug === packSlug
          ? { ...g, indices: nextIndices, dismissed: nextDismissed }
          : g,
      ),
      mix,
      status: 'swapped',
      packTitle: target.packTitle,
      nextPackCount: nextIndices.length,
    };
  }

  // No unused questions remain in this pack pool — remove item & sync mix count
  const nextIndices = target.indices.filter((_, idx) => idx !== positionInGroup);
  if (nextIndices.length === 0) {
    return {
      groups: groups.filter((g) => g.packSlug !== packSlug),
      mix: mix.filter((m) => m.packSlug !== packSlug),
      status: 'removed_pack',
      packTitle: target.packTitle,
      nextPackCount: 0,
    };
  }

  return {
    groups: groups.map((g) =>
      g.packSlug === packSlug
        ? { ...g, indices: nextIndices, dismissed: nextDismissed }
        : g,
    ),
    mix: mix.map((m) => (m.packSlug === packSlug ? { ...m, count: nextIndices.length } : m)),
    status: 'shrunk',
    packTitle: target.packTitle,
    nextPackCount: nextIndices.length,
  };
}

/**
 * Converts drawn groups into concrete `QuestionInput[]` ready for the room.
 */
export function materializeDrawnQuestions(
  groups: DrawnGroup[],
  packsBySlug: Map<string, LibraryPack>,
  timerOverrideSec?: number | null,
): QuestionInput[] {
  const result: QuestionInput[] = [];
  for (const group of groups) {
    const pack = packsBySlug.get(group.packSlug);
    if (!pack) continue;
    for (const qIdx of group.indices) {
      const q = pack.questions[qIdx];
      if (!q) continue;
      result.push(
        timerOverrideSec && timerOverrideSec > 0
          ? { ...q, timeLimitSec: timerOverrideSec }
          : { ...q },
      );
    }
  }
  return result;
}

export function getMixTotal(mix: MixEntry[]): number {
  return mix.reduce((sum, entry) => sum + Math.max(0, entry.count), 0);
}

export function getDrawnTotal(groups: DrawnGroup[]): number {
  return groups.reduce((sum, g) => sum + g.indices.length, 0);
}
