import categoriesRaw from '../../content/categories.json';
import type { QuestionInput, QuestionScoring } from './types';

export type LibraryStatus = 'live' | 'coming_soon';
export type LibraryDifficulty = 'easy' | 'medium' | 'hard';

export interface LibraryCategory {
  slug: string;
  name: string;
  description: string;
  emoji: string;
  status: LibraryStatus;
  sort_order: number;
}

export interface RawPackQuestion {
  prompt: string;
  options: string[];
  correctIndex: number;
  timeLimit: number;
}

export interface RawLibraryPack {
  slug: string;
  category: string;
  title: string;
  description: string;
  difficulty: LibraryDifficulty;
  scoring: QuestionScoring;
  status: LibraryStatus;
  estimated_minutes: number;
  sort_order: number;
  questions: RawPackQuestion[];
}

export interface LibraryPack {
  slug: string;
  category: string;
  title: string;
  description: string;
  difficulty: LibraryDifficulty;
  scoring: QuestionScoring;
  status: LibraryStatus;
  estimated_minutes: number;
  sort_order: number;
  questionCount: number;
  questions: QuestionInput[];
}

const packModules = import.meta.glob<{ default: RawLibraryPack } | RawLibraryPack>(
  '../../content/packs/**/*.json',
  { eager: true },
);

const parsedCategories: LibraryCategory[] = (categoriesRaw as LibraryCategory[])
  .slice()
  .sort((a, b) => a.sort_order - b.sort_order);

const parsedPacks: LibraryPack[] = [];

for (const [filePath, mod] of Object.entries(packModules)) {
  const raw =
    mod && typeof mod === 'object' && 'default' in mod
      ? (mod as { default: RawLibraryPack }).default
      : (mod as RawLibraryPack);

  if (!raw || !raw.slug || !Array.isArray(raw.questions)) {
    console.warn(`[library] Invalid pack JSON at ${filePath}`);
    continue;
  }

  if (raw.status === 'live' && raw.questions.length < 10) {
    console.warn(
      `[library] Pack "${raw.slug}" has fewer than 10 questions (${raw.questions.length}) — skipping live validation.`,
    );
  }

  const scoring: QuestionScoring = raw.scoring === 'majority' ? 'majority' : 'correct';
  const questions: QuestionInput[] = raw.questions.map((q) => ({
    prompt: q.prompt,
    options: q.options,
    correctIndex: q.correctIndex,
    timeLimitSec: q.timeLimit ?? 20,
    scoring,
  }));

  parsedPacks.push({
    slug: raw.slug,
    category: raw.category,
    title: raw.title,
    description: raw.description,
    difficulty: raw.difficulty,
    scoring,
    status: raw.status,
    estimated_minutes: raw.estimated_minutes,
    sort_order: raw.sort_order ?? 99,
    questionCount: questions.length,
    questions,
  });
}

parsedPacks.sort((a, b) => a.sort_order - b.sort_order);

export const LIBRARY_CATEGORIES: LibraryCategory[] = parsedCategories;
export const LIBRARY_PACKS: LibraryPack[] = parsedPacks;

export const LIVE_PACK_COUNT = LIBRARY_PACKS.filter((p) => p.status === 'live').length;
export const TOTAL_PACK_COUNT = LIBRARY_PACKS.length;

export function getPacksForCategory(categorySlug: string): LibraryPack[] {
  return LIBRARY_PACKS.filter((p) => p.category === categorySlug);
}

export function getCategoryPackStats(categorySlug: string): {
  total: number;
  live: number;
  hasLive: boolean;
} {
  const packs = getPacksForCategory(categorySlug);
  const live = packs.filter((p) => p.status === 'live').length;
  return { total: packs.length, live, hasLive: live > 0 };
}

export function getDifficultyLabel(difficulty: LibraryDifficulty): string {
  switch (difficulty) {
    case 'easy':
      return 'Easy';
    case 'medium':
      return 'Medium';
    case 'hard':
      return 'Hard';
  }
}
