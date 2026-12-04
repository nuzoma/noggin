import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Plus,
  Search,
  Shuffle,
  X,
} from 'lucide-react';
import {
  LIBRARY_CATEGORIES,
  LIBRARY_PACKS,
  LIVE_PACK_COUNT,
  getDifficultyLabel,
  type LibraryPack,
} from '../shared/library';
import type { QuestionInput } from '../shared/types';

interface LibraryModalProps {
  currentQuestionCount: number;
  maxQuestions: number;
  existingPrompts: string[];
  onMergeQuestions: (
    incoming: QuestionInput[],
    meta: { packTitles: string[]; shuffleAfter: boolean },
  ) => void;
  onClose: () => void;
}

interface StagedPackEntry {
  pack: LibraryPack;
  indices: number[];
  timerOverride: 'default' | number;
}

const TIMER_OPTIONS = [5, 10, 15, 20, 30];

export function LibraryModal({
  currentQuestionCount,
  maxQuestions,
  existingPrompts,
  onMergeQuestions,
  onClose,
}: LibraryModalProps) {
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewPack, setPreviewPack] = useState<LibraryPack | null>(null);
  const [previewIndices, setPreviewIndices] = useState<Set<number>>(new Set());
  const [previewTimer, setPreviewTimer] = useState<'default' | number>('default');
  const [staged, setStaged] = useState<Record<string, StagedPackEntry>>({});

  const liveCategories = useMemo(
    () => LIBRARY_CATEGORIES.filter((c) => c.status === 'live'),
    [],
  );

  const comingSoonCategoryNames = useMemo(
    () => LIBRARY_CATEGORIES.filter((c) => c.status === 'coming_soon').map((c) => c.name),
    [],
  );

  const categoryMap = useMemo(() => {
    const map = new Map<string, { name: string; emoji: string; order: number }>();
    liveCategories.forEach((c) => {
      map.set(c.slug, { name: c.name, emoji: c.emoji, order: c.sort_order });
    });
    return map;
  }, [liveCategories]);

  const livePacks = useMemo(() => {
    return LIBRARY_PACKS.filter((p) => p.status === 'live' && categoryMap.has(p.category)).sort(
      (a, b) => {
        const orderA = categoryMap.get(a.category)?.order ?? 99;
        const orderB = categoryMap.get(b.category)?.order ?? 99;
        if (orderA !== orderB) return orderA - orderB;
        return a.sort_order - b.sort_order;
      },
    );
  }, [categoryMap]);

  const existingPromptSet = useMemo(
    () => new Set(existingPrompts.map((p) => p.trim().toLowerCase())),
    [existingPrompts],
  );

  const countInRound = (pack: LibraryPack): number =>
    pack.questions.reduce(
      (acc, q) => (existingPromptSet.has(q.prompt.trim().toLowerCase()) ? acc + 1 : acc),
      0,
    );

  const stagedEntries = useMemo(() => Object.values(staged), [staged]);
  const stagedCount = useMemo(
    () => stagedEntries.reduce((sum, entry) => sum + entry.indices.length, 0),
    [stagedEntries],
  );
  const projectedTotal = currentQuestionCount + stagedCount;
  const remainingSlots = Math.max(0, maxQuestions - projectedTotal);
  const fillPct = Math.min(100, Math.round((projectedTotal / maxQuestions) * 100));

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const filteredPacks = useMemo(() => {
    return livePacks.filter((pack) => {
      if (!trimmedQuery && activeCategory !== 'all' && pack.category !== activeCategory) {
        return false;
      }
      if (!trimmedQuery) return true;
      const catName = categoryMap.get(pack.category)?.name.toLowerCase() ?? '';
      return (
        pack.title.toLowerCase().includes(trimmedQuery) ||
        pack.description.toLowerCase().includes(trimmedQuery) ||
        catName.includes(trimmedQuery)
      );
    });
  }, [livePacks, activeCategory, trimmedQuery, categoryMap]);

  const groupedPacks = useMemo(() => {
    if (trimmedQuery || activeCategory !== 'all') {
      return [{ slug: 'flat', label: null as string | null, packs: filteredPacks }];
    }
    const groups: { slug: string; label: string; packs: LibraryPack[] }[] = [];
    for (const cat of liveCategories) {
      const packs = filteredPacks.filter((p) => p.category === cat.slug);
      if (packs.length > 0) {
        groups.push({ slug: cat.slug, label: `${cat.emoji} ${cat.name}`, packs });
      }
    }
    return groups;
  }, [filteredPacks, liveCategories, activeCategory, trimmedQuery]);

  const handleToggleQuickPack = (pack: LibraryPack) => {
    setStaged((prev) => {
      if (prev[pack.slug]) {
        const next = { ...prev };
        delete next[pack.slug];
        return next;
      }
      const currentStaged = Object.values(prev).reduce((s, e) => s + e.indices.length, 0);
      const available = maxQuestions - currentQuestionCount - currentStaged;
      if (pack.questionCount > available) return prev;
      return {
        ...prev,
        [pack.slug]: {
          pack,
          indices: pack.questions.map((_, i) => i),
          timerOverride: 'default',
        },
      };
    });
  };

  const handleOpenPreview = (pack: LibraryPack) => {
    const existing = staged[pack.slug];
    setPreviewPack(pack);
    setPreviewIndices(new Set(existing ? existing.indices : []));
    setPreviewTimer(existing ? existing.timerOverride : 'default');
  };

  const otherStagedCount = previewPack
    ? stagedCount - (staged[previewPack.slug]?.indices.length ?? 0)
    : stagedCount;
  const maxPickableForPreview = Math.max(0, maxQuestions - currentQuestionCount - otherStagedCount);

  const togglePreviewIndex = (idx: number) => {
    setPreviewIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else if (next.size < maxPickableForPreview) {
        next.add(idx);
      }
      return next;
    });
  };

  const handleApplyPreview = (mode: 'selected' | 'all' | 'remove') => {
    if (!previewPack) return;
    setStaged((prev) => {
      const next = { ...prev };
      if (mode === 'remove') {
        delete next[previewPack.slug];
        return next;
      }
      const indices =
        mode === 'all'
          ? previewPack.questions.map((_, i) => i).slice(0, maxPickableForPreview)
          : Array.from(previewIndices).sort((a, b) => a - b);
      if (indices.length === 0) {
        delete next[previewPack.slug];
        return next;
      }
      next[previewPack.slug] = {
        pack: previewPack,
        indices,
        timerOverride: previewTimer,
      };
      return next;
    });
    setPreviewPack(null);
  };

  const handleCommit = (shuffleAfter: boolean) => {
    if (stagedEntries.length === 0) return;
    const incoming: QuestionInput[] = [];
    const packTitles: string[] = [];

    for (const entry of stagedEntries) {
      packTitles.push(entry.pack.title);
      for (const idx of entry.indices) {
        const q = entry.pack.questions[idx];
        if (!q) continue;
        incoming.push(
          entry.timerOverride === 'default'
            ? q
            : { ...q, timeLimitSec: entry.timerOverride },
        );
      }
    }

    if (incoming.length === 0) return;
    onMergeQuestions(incoming, { packTitles, shuffleAfter });
    onClose();
  };

  const canShuffleOnAdd =
    stagedCount > 0 && (stagedEntries.length > 1 || currentQuestionCount > 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="The library"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-surface rounded-2xl border border-border w-full max-w-2xl h-[min(92vh,780px)] flex flex-col overflow-hidden min-w-0">
        {/* Header */}
        <div className="px-5 sm:px-6 pt-5 pb-3.5 shrink-0 space-y-3 border-b border-border">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              {previewPack ? (
                <>
                  <button
                    type="button"
                    onClick={() => setPreviewPack(null)}
                    className="btn-ghost inline-flex items-center gap-1.5 text-sm -ml-1.5 px-1.5 py-0.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to library
                  </button>
                  <h2 className="font-display font-semibold text-2xl leading-tight text-text truncate pt-0.5">
                    {previewPack.title}
                  </h2>
                  <p className="text-xs text-muted tabular-nums">
                    {previewPack.questionCount} questions · ~{previewPack.estimated_minutes} min ·{' '}
                    {getDifficultyLabel(previewPack.difficulty)}
                    {previewPack.scoring === 'majority' ? ' · Majority rules' : ''}
                  </p>
                </>
              ) : (
                <>
                  <h2 className="font-display font-semibold text-2xl leading-tight text-text">
                    The library
                  </h2>
                  <p className="text-sm text-muted tabular-nums">
                    {LIVE_PACK_COUNT} packs · Tap + to mix packs together, or open any pack to pick
                    questions.
                  </p>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close library"
              className="btn-secondary w-9 h-9 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Search + Category Filter Tabs (Browse View Only) */}
          {!previewPack && (
            <div className="space-y-2.5">
              <div className="relative">
                <Search
                  className="w-4 h-4 text-faint absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search packs or topics…"
                  aria-label="Search packs"
                  className="w-full h-10 rounded-[12px] border border-border bg-bg pl-9 pr-9 text-sm text-text placeholder:text-faint focus:outline-none focus:border-accent transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="w-7 h-7 flex items-center justify-center text-muted hover:text-text absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div
                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 -mx-1 px-1"
                role="tablist"
                aria-label="Filter by category"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={!trimmedQuery && activeCategory === 'all'}
                  onClick={() => {
                    setActiveCategory('all');
                    setSearchQuery('');
                  }}
                  className={`px-3 h-8 rounded-[10px] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    !trimmedQuery && activeCategory === 'all'
                      ? 'bg-accent text-on-accent'
                      : 'bg-surface-2 text-muted hover:text-text'
                  }`}
                >
                  All
                </button>
                {liveCategories.map((cat) => {
                  const selected = !trimmedQuery && activeCategory === cat.slug;
                  return (
                    <button
                      key={cat.slug}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => {
                        setActiveCategory(cat.slug);
                        setSearchQuery('');
                      }}
                      className={`px-3 h-8 rounded-[10px] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-accent text-on-accent'
                          : 'bg-surface-2 text-muted hover:text-text'
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Body */}
        {!previewPack ? (
          <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4 space-y-6">
            {filteredPacks.length === 0 ? (
              <div className="py-14 text-center space-y-2">
                <p className="text-sm font-medium text-text">No packs match “{searchQuery}”</p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-xs font-medium text-accent hover:underline underline-offset-4 cursor-pointer"
                >
                  Clear search
                </button>
              </div>
            ) : (
              groupedPacks.map((group) => (
                <section key={group.slug} className="space-y-1">
                  {group.label && (
                    <h3 className="field-label px-0.5 pb-1">{group.label}</h3>
                  )}
                  <div className="divide-y divide-border border-y border-border">
                    {group.packs.map((pack) => {
                      const entry = staged[pack.slug];
                      const isStaged = Boolean(entry);
                      const isPartial =
                        isStaged && entry.indices.length < pack.questionCount;
                      const inRound = countInRound(pack);
                      const allInRound = inRound === pack.questionCount;
                      const tooLarge = !isStaged && pack.questionCount > remainingSlots;
                      const catName = categoryMap.get(pack.category)?.name;

                      return (
                        <div
                          key={pack.slug}
                          className="min-h-[68px] py-3 flex items-center justify-between gap-3"
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenPreview(pack)}
                            className="flex-1 min-w-0 text-left group cursor-pointer py-0.5"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-display font-medium text-base text-text group-hover:text-accent transition-colors truncate">
                                {pack.title}
                              </span>
                              <ChevronRight
                                className="w-3.5 h-3.5 text-faint group-hover:text-accent transition-colors shrink-0"
                                aria-hidden="true"
                              />
                            </div>
                            <p className="text-xs text-muted tabular-nums truncate mt-0.5">
                              {pack.questionCount} questions · ~{pack.estimated_minutes} min ·{' '}
                              {getDifficultyLabel(pack.difficulty)}
                              {pack.scoring === 'majority' ? ' · Majority' : ''}
                              {trimmedQuery && catName ? ` · ${catName}` : ''}
                              {inRound > 0 && !isStaged
                                ? allInRound
                                  ? ' · In round'
                                  : ` · ${inRound} in round`
                                : ''}
                            </p>
                          </button>

                          <button
                            type="button"
                            disabled={(tooLarge || allInRound) && !isStaged}
                            onClick={() => handleToggleQuickPack(pack)}
                            aria-label={
                              isStaged
                                ? `Remove ${pack.title} from selection`
                                : `Add ${pack.title} (${pack.questionCount} questions)`
                            }
                            className={`h-10 px-3.5 rounded-[11px] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 tabular-nums transition-colors cursor-pointer ${
                              isStaged
                                ? 'bg-accent text-on-accent'
                                : allInRound
                                  ? 'bg-surface-2 text-faint cursor-default'
                                  : tooLarge
                                    ? 'bg-surface-2 text-faint cursor-not-allowed'
                                    : 'btn-secondary hover:border-accent hover:text-accent'
                            }`}
                          >
                            {isStaged ? (
                              <>
                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                {isPartial ? `${entry.indices.length} picked` : 'Added'}
                              </>
                            ) : allInRound ? (
                              'In round'
                            ) : tooLarge ? (
                              remainingSlots > 0 ? `Max ${remainingSlots}` : 'Full'
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" />
                                {pack.questionCount}
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))
            )}

            {!trimmedQuery && activeCategory === 'all' && comingSoonCategoryNames.length > 0 && (
              <p className="text-xs text-faint pt-1 pb-2 leading-relaxed">
                Coming soon · {comingSoonCategoryNames.join(' · ')}
              </p>
            )}
          </div>
        ) : (
          /* Unified Preview + Cherry-Pick View */
          <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4 space-y-4">
            {previewPack.description && (
              <p className="text-sm text-muted leading-relaxed">{previewPack.description}</p>
            )}

            {/* Timer override bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-3 border-y border-border min-w-0">
              <div className="min-w-0">
                <p className="field-label">Timer</p>
                <p className="text-xs text-muted">
                  {previewTimer === 'default'
                    ? 'Built-in pack pace'
                    : `Override all to ${previewTimer}s`}
                </p>
              </div>
              <div className="w-full sm:w-auto grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-[12px] bg-surface-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setPreviewTimer('default')}
                  className={`px-2.5 py-1.5 sm:py-1 rounded-[8px] text-xs font-medium text-center transition-colors cursor-pointer whitespace-nowrap min-w-0 ${
                    previewTimer === 'default'
                      ? 'bg-accent text-on-accent'
                      : 'text-muted hover:text-text'
                  }`}
                >
                  Pack pace
                </button>
                {TIMER_OPTIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setPreviewTimer(sec)}
                    className={`px-2 py-1.5 sm:py-1 rounded-[8px] text-xs font-mono font-medium text-center tabular-nums transition-colors cursor-pointer whitespace-nowrap min-w-0 ${
                      previewTimer === sec
                        ? 'bg-accent text-on-accent'
                        : 'text-muted hover:text-text'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            {/* Question checklist */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="field-label tabular-nums">
                  {previewIndices.size > 0
                    ? `${previewIndices.size} of ${previewPack.questionCount} selected`
                    : `Tap questions to pick individually`}
                </span>
                <div className="flex items-center gap-3 text-xs font-medium">
                  {previewIndices.size > 0 ? (
                    <button
                      type="button"
                      onClick={() => setPreviewIndices(new Set())}
                      className="text-muted hover:text-text cursor-pointer"
                    >
                      Clear
                    </button>
                  ) : (
                    maxPickableForPreview > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewIndices(
                            new Set(
                              previewPack.questions
                                .map((_, i) => i)
                                .slice(0, maxPickableForPreview),
                            ),
                          )
                        }
                        className="text-accent hover:underline underline-offset-4 cursor-pointer tabular-nums"
                      >
                        Select{' '}
                        {Math.min(previewPack.questionCount, maxPickableForPreview)}
                      </button>
                    )
                  )}
                </div>
              </div>

              {maxPickableForPreview === 0 && (
                <p className="text-xs text-danger tabular-nums">
                  Round is at {maxQuestions}/{maxQuestions}. Remove another pack to add questions
                  here.
                </p>
              )}

              <div className="divide-y divide-border border-y border-border">
                {previewPack.questions.map((q, idx) => {
                  const checked = previewIndices.has(idx);
                  const alreadyInRound = existingPromptSet.has(q.prompt.trim().toLowerCase());
                  const atCap = !checked && previewIndices.size >= maxPickableForPreview;
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={atCap}
                      onClick={() => togglePreviewIndex(idx)}
                      className="w-full min-h-[52px] py-3 px-0.5 flex items-start gap-3 text-left cursor-pointer hover:bg-surface-2/40 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                    >
                      <span
                        className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-accent border-accent text-on-accent'
                            : 'border-border bg-surface'
                        }`}
                        aria-hidden="true"
                      >
                        {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
                      </span>
                      <span className="font-mono text-xs text-faint tabular-nums w-5 pt-0.5 shrink-0">
                        {idx + 1}
                      </span>
                      <span className="flex-1 min-w-0 text-sm text-text leading-snug">
                        {q.prompt}
                        {alreadyInRound && (
                          <span className="text-xs text-faint ml-2 whitespace-nowrap">
                            · In round
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        {previewPack ? (
          <div className="px-5 sm:px-6 py-4 border-t border-border shrink-0 flex flex-wrap items-center justify-between gap-2.5 bg-surface">
            {staged[previewPack.slug] ? (
              <button
                type="button"
                onClick={() => handleApplyPreview('remove')}
                className="btn-ghost px-3 h-11 text-sm text-danger cursor-pointer whitespace-nowrap"
              >
                Remove pack
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setPreviewPack(null)}
                className="btn-ghost px-3 h-11 text-sm cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            )}

            <div className="flex items-center gap-2 ml-auto">
              {previewIndices.size > 0 ? (
                <button
                  type="button"
                  onClick={() => handleApplyPreview('selected')}
                  className="btn-primary px-5 h-11 text-sm inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap tabular-nums"
                >
                  <Check className="w-4 h-4" />
                  Keep {previewIndices.size} selected
                </button>
              ) : (
                <button
                  type="button"
                  disabled={maxPickableForPreview === 0}
                  onClick={() => handleApplyPreview('all')}
                  className="btn-primary px-5 h-11 text-sm inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap tabular-nums"
                >
                  <Plus className="w-4 h-4" />
                  {previewPack.questionCount <= maxPickableForPreview
                    ? `Select all ${previewPack.questionCount}`
                    : `Select first ${maxPickableForPreview}`}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="border-t border-border shrink-0 bg-surface">
            <div className="w-full h-1 bg-surface-2 overflow-hidden" aria-hidden="true">
              <div
                className="h-full bg-progress-grad transition-all duration-200"
                style={{ width: `${fillPct}%` }}
              />
            </div>
            <div className="px-5 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center justify-between sm:justify-start gap-3 min-w-0">
                <p className="text-sm text-text font-medium tabular-nums truncate">
                  {stagedCount > 0 ? (
                    <>
                      +{stagedCount} selected{' '}
                      <span className="text-muted font-normal">
                        · {projectedTotal}/{maxQuestions} in round
                      </span>
                    </>
                  ) : (
                    <span className="text-muted font-normal">
                      {currentQuestionCount}/{maxQuestions} in round
                    </span>
                  )}
                </p>
                {stagedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setStaged({})}
                    className="text-xs font-medium text-muted hover:text-text cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {canShuffleOnAdd && (
                  <button
                    type="button"
                    onClick={() => handleCommit(true)}
                    className="btn-secondary flex-1 sm:flex-none px-4 h-11 text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    Add &amp; shuffle
                  </button>
                )}
                <button
                  type="button"
                  disabled={stagedCount === 0}
                  onClick={() => handleCommit(false)}
                  className="btn-primary flex-1 sm:flex-none px-5 h-11 text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap tabular-nums"
                >
                  {stagedCount > 0 ? `Add ${stagedCount}` : 'Select packs'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
