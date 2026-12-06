import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Check,
  ChevronRight,
  Minus,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  LIBRARY_CATEGORIES,
  LIBRARY_PACKS,
  LIVE_PACK_COUNT,
  getDifficultyLabel,
  type LibraryPack,
} from '../shared/library';
import {
  MIX_MAX_QUESTIONS,
  MIX_MIN_QUESTIONS,
  buildDrawnRound,
  getDefaultPackCount,
  getDrawnTotal,
  getMixTotal,
  removeAndRedrawQuestion,
  type DrawnGroup,
  type DrawnRoundState,
  type MixEntry,
} from '../lib/mixBuilder';

export type LibraryModalView = 'browse' | 'preview' | 'mix' | 'drawn';

interface LibraryModalProps {
  initialView?: 'browse' | 'mix' | 'drawn';
  initialMix: MixEntry[];
  initialDrawnGroups?: DrawnGroup[];
  /** True when a non-mix custom draft is already at the 50-question limit */
  draftAtMax?: boolean;
  onSyncMix: (mix: MixEntry[]) => void;
  onApplyDrawnRound: (state: DrawnRoundState, mode: 'start' | 'save') => void;
  onClose: () => void;
}

interface ToastState {
  message: string;
  canUndo?: boolean;
}

export function LibraryModal({
  initialView = 'browse',
  initialMix,
  initialDrawnGroups = [],
  draftAtMax = false,
  onSyncMix,
  onApplyDrawnRound,
  onClose,
}: LibraryModalProps) {
  const [view, setView] = useState<LibraryModalView>(() => {
    if (initialView === 'drawn' && initialDrawnGroups.length > 0) return 'drawn';
    if (initialView === 'mix') return 'mix';
    return 'browse';
  });
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewPack, setPreviewPack] = useState<LibraryPack | null>(null);
  const [mix, setMix] = useState<MixEntry[]>(() =>
    initialMix.filter((entry) => entry.count > 0),
  );
  const [drawnGroups, setDrawnGroups] = useState<DrawnGroup[]>(() => initialDrawnGroups);
  const [undoSnapshot, setUndoSnapshot] = useState<DrawnGroup[] | null>(null);
  const [swappedKey, setSwappedKey] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (next: ToastState, durationMs = 5000) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(next);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      setUndoSnapshot(null);
      toastTimerRef.current = null;
    }, durationMs);
  };

  const clearToast = () => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!swappedKey) return;
    const t = window.setTimeout(() => setSwappedKey(null), 900);
    return () => window.clearTimeout(t);
  }, [swappedKey]);

  const updateMix = (updater: (prev: MixEntry[]) => MixEntry[]) => {
    setMix((prev) => {
      const next = updater(prev).filter((e) => e.count > 0);
      onSyncMix(next);
      return next;
    });
  };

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
    LIBRARY_CATEGORIES.forEach((c) => {
      map.set(c.slug, { name: c.name, emoji: c.emoji, order: c.sort_order });
    });
    return map;
  }, []);

  const categoryNames = useMemo(() => {
    const map = new Map<string, string>();
    LIBRARY_CATEGORIES.forEach((c) => map.set(c.slug, c.name));
    return map;
  }, []);

  const packsBySlug = useMemo(() => {
    const map = new Map<string, LibraryPack>();
    LIBRARY_PACKS.forEach((p) => map.set(p.slug, p));
    return map;
  }, []);

  const catalogPacks = useMemo(() => {
    const liveCatSlugs = new Set(liveCategories.map((c) => c.slug));
    return LIBRARY_PACKS.filter((p) => liveCatSlugs.has(p.category)).sort((a, b) => {
      const orderA = categoryMap.get(a.category)?.order ?? 99;
      const orderB = categoryMap.get(b.category)?.order ?? 99;
      if (orderA !== orderB) return orderA - orderB;
      if (a.status !== b.status) return a.status === 'live' ? -1 : 1;
      return a.sort_order - b.sort_order;
    });
  }, [liveCategories, categoryMap]);

  const mixMap = useMemo(() => {
    const map = new Map<string, number>();
    mix.forEach((entry) => map.set(entry.packSlug, entry.count));
    return map;
  }, [mix]);

  const mixTotal = useMemo(() => getMixTotal(mix), [mix]);
  const remainingCapacity = Math.max(0, MIX_MAX_QUESTIONS - mixTotal);
  const canDraw = mixTotal >= MIX_MIN_QUESTIONS && mixTotal <= MIX_MAX_QUESTIONS;
  const fillPct = Math.min(100, Math.round((mixTotal / MIX_MAX_QUESTIONS) * 100));

  const drawnTotal = useMemo(() => getDrawnTotal(drawnGroups), [drawnGroups]);
  const canStartDrawn = drawnTotal >= MIX_MIN_QUESTIONS && drawnTotal <= MIX_MAX_QUESTIONS;

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const filteredPacks = useMemo(() => {
    return catalogPacks.filter((pack) => {
      // Only surface coming-soon packs when browsing a specific category or searching
      if (pack.status === 'coming_soon' && !trimmedQuery && activeCategory === 'all') {
        return false;
      }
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
  }, [catalogPacks, activeCategory, trimmedQuery, categoryMap]);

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

  const canAddNewPack = !draftAtMax && remainingCapacity > 0;

  const handleTogglePackInMix = (pack: LibraryPack) => {
    if (pack.status !== 'live' || pack.questionCount === 0) return;
    const isInMix = mixMap.has(pack.slug);
    if (isInMix) {
      updateMix((prev) => prev.filter((e) => e.packSlug !== pack.slug));
      return;
    }
    if (!canAddNewPack) return;
    const initialCount = getDefaultPackCount(pack.questionCount, remainingCapacity);
    if (initialCount <= 0) return;
    updateMix((prev) => [...prev, { packSlug: pack.slug, count: initialCount }]);
  };

  const handleAddPreviewPackToMix = (pack: LibraryPack) => {
    if (pack.status !== 'live' || pack.questionCount === 0) return;
    if (!mixMap.has(pack.slug)) {
      if (!canAddNewPack) return;
      const initialCount = getDefaultPackCount(pack.questionCount, remainingCapacity);
      if (initialCount <= 0) return;
      updateMix((prev) => [...prev, { packSlug: pack.slug, count: initialCount }]);
    }
    setPreviewPack(null);
    setView('browse');
    showToast({ message: `Added ${pack.title} to your mix.` }, 2800);
  };

  const handleRemovePreviewPack = (pack: LibraryPack) => {
    updateMix((prev) => prev.filter((e) => e.packSlug !== pack.slug));
    setPreviewPack(null);
    setView('browse');
  };

  const handleStepPack = (packSlug: string, delta: -1 | 1) => {
    const pack = packsBySlug.get(packSlug);
    if (!pack) return;
    updateMix((prev) => {
      const current = prev.find((e) => e.packSlug === packSlug)?.count ?? 0;
      const otherTotal = prev.reduce(
        (sum, e) => (e.packSlug === packSlug ? sum : sum + e.count),
        0,
      );
      const maxForPack = Math.min(
        pack.questionCount,
        Math.max(0, MIX_MAX_QUESTIONS - otherTotal),
      );
      const nextCount = Math.max(0, Math.min(maxForPack, current + delta));
      if (nextCount === 0) {
        return prev.filter((e) => e.packSlug !== packSlug);
      }
      return prev.map((e) => (e.packSlug === packSlug ? { ...e, count: nextCount } : e));
    });
  };

  const handleDrawRound = () => {
    if (!canDraw) return;
    const groups = buildDrawnRound(mix, packsBySlug, categoryNames);
    setDrawnGroups(groups);
    setUndoSnapshot(null);
    clearToast();
    setView('drawn');
  };

  const handleReshuffle = () => {
    if (drawnGroups.length === 0) return;
    const prevSnapshot = drawnGroups.map((g) => ({
      ...g,
      indices: g.indices.slice(),
      dismissed: g.dismissed.slice(),
    }));
    const activeMix: MixEntry[] = drawnGroups.map((g) => ({
      packSlug: g.packSlug,
      count: g.indices.length,
    }));
    const nextGroups = buildDrawnRound(activeMix, packsBySlug, categoryNames, drawnGroups);
    setUndoSnapshot(prevSnapshot);
    setDrawnGroups(nextGroups);
    showToast({ message: 'Questions reshuffled.', canUndo: true }, 5000);
  };

  const handleUndoReshuffle = () => {
    if (!undoSnapshot) return;
    setDrawnGroups(undoSnapshot);
    setUndoSnapshot(null);
    clearToast();
  };

  const handleRemoveDrawnQuestion = (packSlug: string, posInGroup: number) => {
    const result = removeAndRedrawQuestion(drawnGroups, mix, packSlug, posInGroup);
    setDrawnGroups(result.groups);
    setMix(result.mix);
    onSyncMix(result.mix);
    setUndoSnapshot(null);

    if (result.status === 'swapped') {
      setSwappedKey(`${packSlug}:${posInGroup}`);
      showToast({ message: `Swapped 1 question in ${result.packTitle}.` }, 2600);
    } else if (result.status === 'removed_pack') {
      showToast({ message: `Removed ${result.packTitle} from your round.` }, 3200);
    } else {
      showToast(
        {
          message: `No unused questions left in ${result.packTitle} — now ${result.nextPackCount}.`,
        },
        3400,
      );
    }
  };

  const handleEditMixFromDrawn = () => {
    // Preserve current mix counts; discard drawn questions per spec
    setDrawnGroups([]);
    setUndoSnapshot(null);
    clearToast();
    setView('mix');
  };

  const handleCommitDrawn = (mode: 'start' | 'save') => {
    if (drawnGroups.length === 0) return;
    if (mode === 'start' && !canStartDrawn) return;
    onApplyDrawnRound({ mix, groups: drawnGroups }, mode);
    onClose();
  };

  const renderTotalLine = () => {
    if (mixTotal < MIX_MIN_QUESTIONS) {
      const needed = MIX_MIN_QUESTIONS - mixTotal;
      return `Total: ${mixTotal} ${mixTotal === 1 ? 'question' : 'questions'} · add at least ${needed} more`;
    }
    if (mixTotal > MIX_MAX_QUESTIONS) {
      const over = mixTotal - MIX_MAX_QUESTIONS;
      return `Total: ${mixTotal} questions · that's ${over} over the max`;
    }
    return `Total: ${mixTotal} questions`;
  };

  let runningNumber = 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={
        view === 'mix'
          ? 'Your mix'
          : view === 'drawn'
            ? `Your round, ${drawnTotal} questions`
            : view === 'preview' && previewPack
              ? previewPack.title
              : 'The library'
      }
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-surface rounded-2xl border border-border w-full max-w-2xl h-[min(92vh,780px)] flex flex-col overflow-hidden min-w-0">
        {/* Header */}
        <div className="px-5 sm:px-6 pt-5 pb-3.5 shrink-0 space-y-3 border-b border-border">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5 flex-1">
              {view === 'preview' && previewPack ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewPack(null);
                      setView('browse');
                    }}
                    className="btn-ghost inline-flex items-center gap-1.5 text-sm -ml-1.5 px-1.5 py-0.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    library
                  </button>
                  <h2 className="font-display font-semibold text-2xl leading-tight text-text truncate pt-0.5">
                    {previewPack.title}
                  </h2>
                  <p className="text-xs text-muted tabular-nums">
                    {categoryNames.get(previewPack.category) ?? previewPack.category} ·{' '}
                    {previewPack.status === 'coming_soon'
                      ? 'Coming soon'
                      : `${previewPack.questionCount} questions available · ~${previewPack.estimated_minutes} min · ${getDifficultyLabel(previewPack.difficulty)}`}
                    {previewPack.scoring === 'majority' ? ' · Majority rules' : ''}
                  </p>
                </>
              ) : view === 'mix' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      clearToast();
                      setView('browse');
                    }}
                    className="btn-ghost inline-flex items-center gap-1.5 text-sm -ml-1.5 px-1.5 py-0.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    library
                  </button>
                  <h2 className="font-display font-semibold text-2xl leading-tight text-text pt-0.5">
                    Your mix
                  </h2>
                  <p className="text-sm text-muted">
                    Build a round from any packs. Pick how many from each.
                  </p>
                </>
              ) : view === 'drawn' ? (
                <>
                  <button
                    type="button"
                    onClick={handleEditMixFromDrawn}
                    className="btn-ghost inline-flex items-center gap-1.5 text-sm -ml-1.5 px-1.5 py-0.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    mix
                  </button>
                  <h2 className="font-display font-semibold text-2xl leading-tight text-text tabular-nums pt-0.5">
                    Your round · {drawnTotal} {drawnTotal === 1 ? 'question' : 'questions'}
                  </h2>
                  <p className="text-sm text-muted">
                    Prompts only — options and answers stay hidden until you play.
                  </p>
                </>
              ) : (
                <>
                  <h2 className="font-display font-semibold text-2xl leading-tight text-text">
                    The library
                  </h2>
                  <p className="text-sm text-muted tabular-nums">
                    {LIVE_PACK_COUNT} packs · Pick packs for your mix, then choose how many to draw
                    from each.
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
          {view === 'browse' && (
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

        {/* Inline Toast Banner */}
        {toast && (
          <div
            role="status"
            className="mx-5 sm:mx-6 mt-3 shrink-0 rounded-xl bg-accent-soft px-4 py-2.5 flex items-center justify-between gap-3 text-sm"
          >
            <span className="font-medium text-accent">{toast.message}</span>
            <div className="flex items-center gap-2 shrink-0">
              {toast.canUndo && undoSnapshot && (
                <button
                  type="button"
                  onClick={handleUndoReshuffle}
                  className="px-2.5 py-1 rounded-lg bg-surface text-text border border-border text-xs font-semibold hover:border-accent cursor-pointer"
                >
                  Undo
                </button>
              )}
              <button
                type="button"
                onClick={clearToast}
                aria-label="Dismiss notification"
                className="text-accent/70 hover:text-accent cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        {view === 'browse' && (
          <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4 space-y-6">
            {draftAtMax && (
              <p className="text-xs font-medium text-danger">
                Your round draft is already at {MIX_MAX_QUESTIONS} questions. Clear some to build a
                new mix.
              </p>
            )}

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
                      const isComingSoon = pack.status === 'coming_soon' || pack.questionCount === 0;
                      const inMixCount = mixMap.get(pack.slug) ?? 0;
                      const isInMix = inMixCount > 0;
                      const blockedByCap = !isInMix && !canAddNewPack;
                      const catName = categoryNames.get(pack.category);

                      return (
                        <div
                          key={pack.slug}
                          className={`min-h-[68px] py-3 flex items-center justify-between gap-3 ${
                            isComingSoon ? 'opacity-55' : ''
                          }`}
                        >
                          <button
                            type="button"
                            disabled={isComingSoon}
                            onClick={() => {
                              setPreviewPack(pack);
                              setView('preview');
                            }}
                            className="flex-1 min-w-0 text-left group cursor-pointer disabled:cursor-default py-0.5"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-display font-medium text-base text-text group-hover:text-accent group-disabled:group-hover:text-text transition-colors truncate">
                                {pack.title}
                              </span>
                              {!isComingSoon && (
                                <ChevronRight
                                  className="w-3.5 h-3.5 text-faint group-hover:text-accent transition-colors shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                            </div>
                            <p className="text-xs text-muted tabular-nums truncate mt-0.5">
                              {isComingSoon
                                ? 'Coming soon'
                                : `${pack.questionCount} available · ${getDifficultyLabel(pack.difficulty)}${
                                    pack.scoring === 'majority' ? ' · Majority' : ''
                                  }${trimmedQuery && catName ? ` · ${catName}` : ''}`}
                            </p>
                          </button>

                          <button
                            type="button"
                            disabled={isComingSoon || blockedByCap}
                            onClick={() => handleTogglePackInMix(pack)}
                            aria-label={
                              isComingSoon
                                ? `${pack.title} coming soon`
                                : isInMix
                                  ? `Remove ${pack.title} from mix`
                                  : `Add ${pack.title} to mix`
                            }
                            className={`h-10 px-3.5 rounded-[12px] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                              isComingSoon
                                ? 'bg-surface-2 text-faint cursor-not-allowed'
                                : isInMix
                                  ? 'bg-accent text-on-accent cursor-pointer'
                                  : blockedByCap
                                    ? 'bg-surface-2 text-faint cursor-not-allowed'
                                    : 'btn-secondary hover:border-accent hover:text-accent cursor-pointer'
                            }`}
                          >
                            {isComingSoon ? (
                              'Soon'
                            ) : isInMix ? (
                              <>
                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                In mix ({inMixCount})
                              </>
                            ) : blockedByCap ? (
                              `Max ${MIX_MAX_QUESTIONS}`
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" />
                                Add to mix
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
        )}

        {view === 'preview' && previewPack && (
          <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
            {previewPack.description && (
              <p className="text-sm text-muted leading-relaxed">{previewPack.description}</p>
            )}

            {previewPack.status === 'coming_soon' || previewPack.questionCount === 0 ? (
              <div className="py-10 text-center text-sm text-muted">
                This pack is coming soon and can&apos;t be added to a mix yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="field-label">Sample prompts</span>
                  <span className="text-xs text-faint tabular-nums">
                    Pool of {previewPack.questionCount}
                  </span>
                </div>
                <div className="divide-y divide-border border-y border-border">
                  {previewPack.questions.slice(0, 3).map((q, idx) => (
                    <div key={idx} className="py-3.5 flex items-baseline gap-3">
                      <span className="font-mono text-xs text-faint tabular-nums w-5 shrink-0">
                        {idx + 1}
                      </span>
                      <p className="text-sm text-text leading-snug">{q.prompt}</p>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-faint leading-relaxed">
                  Add this pack to your mix to choose how many questions get drawn at random.
                  Options and answers stay hidden so nobody can spoil the pool.
                </p>
              </div>
            )}
          </div>
        )}

        {view === 'mix' && (
          <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4">
            {mix.length === 0 ? (
              <div className="py-16 text-center space-y-4">
                <p className="text-sm text-muted">
                  Your mix is empty. Add a pack from the library.
                </p>
                <button
                  type="button"
                  onClick={() => setView('browse')}
                  className="btn-secondary px-4 h-10 text-sm inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Browse the library
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="divide-y divide-border border-y border-border">
                  {mix.map((entry) => {
                    const pack = packsBySlug.get(entry.packSlug);
                    if (!pack) return null;
                    const catName = categoryNames.get(pack.category) ?? pack.category;
                    const otherTotal = mixTotal - entry.count;
                    const maxForPack = Math.min(
                      pack.questionCount,
                      Math.max(entry.count, MIX_MAX_QUESTIONS - otherTotal),
                    );
                    const atMax = entry.count >= maxForPack;

                    return (
                      <div key={pack.slug} className="py-4 space-y-3">
                        <div className="min-w-0">
                          <h3 className="font-display font-semibold text-base text-text truncate">
                            {pack.title}
                          </h3>
                          <p className="text-xs text-muted tabular-nums mt-0.5">
                            {catName} · {pack.questionCount} questions available
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-4">
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => handleStepPack(pack.slug, -1)}
                              aria-label={
                                entry.count === 1
                                  ? `Remove ${pack.title} from mix`
                                  : `Decrease ${pack.title} count`
                              }
                              className="btn-secondary w-10 h-10 flex items-center justify-center cursor-pointer"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span className="font-mono font-bold text-base text-text tabular-nums w-8 text-center">
                              {entry.count}
                            </span>
                            <button
                              type="button"
                              disabled={atMax}
                              onClick={() => handleStepPack(pack.slug, 1)}
                              aria-label={`Increase ${pack.title} count`}
                              className="btn-secondary w-10 h-10 flex items-center justify-center cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>

                          <span className="font-mono font-semibold text-sm text-muted tabular-nums">
                            {entry.count}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {canAddNewPack && (
                  <button
                    type="button"
                    onClick={() => setView('browse')}
                    className="btn-ghost inline-flex items-center gap-1.5 text-sm px-1 py-1 text-accent cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add another pack
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {view === 'drawn' && (
          <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4 space-y-6">
            {drawnGroups.length === 0 ? (
              <div className="py-16 text-center space-y-4">
                <p className="text-sm text-muted">
                  Your mix is empty. Add a pack from the library.
                </p>
                <button
                  type="button"
                  onClick={() => setView('browse')}
                  className="btn-secondary px-4 h-10 text-sm inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Browse the library
                </button>
              </div>
            ) : (
              drawnGroups.map((group) => {
                const pack = packsBySlug.get(group.packSlug);
                if (!pack) return null;
                return (
                  <section key={group.packSlug} className="space-y-1.5">
                    <h3 className="font-display font-semibold text-sm text-text tabular-nums px-0.5">
                      {group.packTitle}{' '}
                      <span className="text-muted font-normal">
                        · {group.indices.length} drawn
                      </span>
                    </h3>
                    <div className="divide-y divide-border border-y border-border">
                      {group.indices.map((qIdx, pos) => {
                        runningNumber += 1;
                        const q = pack.questions[qIdx];
                        if (!q) return null;
                        const isSwapped = swappedKey === `${group.packSlug}:${pos}`;
                        return (
                          <div
                            key={`${group.packSlug}-${pos}-${qIdx}`}
                            className={`py-3 px-1 flex items-start justify-between gap-3 transition-colors ${
                              isSwapped ? 'bg-accent-soft/70' : ''
                            }`}
                          >
                            <div className="flex items-baseline gap-3 min-w-0 flex-1">
                              <span className="font-mono text-xs text-faint tabular-nums w-6 shrink-0">
                                {runningNumber}
                              </span>
                              <p className="text-sm text-text leading-snug break-words">
                                {q.prompt}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveDrawnQuestion(group.packSlug, pos)}
                              title="Remove and re-draw"
                              aria-label="Remove and re-draw"
                              className="w-8 h-8 -my-1 rounded-lg flex items-center justify-center text-faint hover:text-danger hover:bg-danger-soft/60 shrink-0 transition-colors cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })
            )}
          </div>
        )}

        {/* Footer */}
        {view === 'browse' && (
          <div className="border-t border-border shrink-0 bg-surface">
            <div className="w-full h-1 bg-surface-2 overflow-hidden" aria-hidden="true">
              <div
                className="h-full bg-progress-grad transition-all duration-200"
                style={{ width: `${fillPct}%` }}
              />
            </div>
            <div className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center justify-between sm:justify-start gap-3 min-w-0">
                <p className="text-sm font-medium text-text tabular-nums truncate">
                  {mix.length > 0 ? (
                    <>
                      {mix.length} {mix.length === 1 ? 'pack' : 'packs'} in mix{' '}
                      <span className="text-muted font-normal">· {mixTotal} questions</span>
                    </>
                  ) : (
                    <span className="text-muted font-normal">
                      Pick packs to build your mix
                    </span>
                  )}
                </p>
                {mix.length > 0 && (
                  <button
                    type="button"
                    onClick={() => updateMix(() => [])}
                    className="text-xs font-medium text-muted hover:text-text cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Clear
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={mix.length === 0}
                onClick={() => {
                  clearToast();
                  setView('mix');
                }}
                className="btn-primary px-5 h-11 text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap tabular-nums shrink-0"
              >
                {mix.length > 0 ? (
                  <>
                    Your mix
                    <ArrowRight className="w-4 h-4" />
                  </>
                ) : (
                  'Your mix'
                )}
              </button>
            </div>
          </div>
        )}

        {view === 'preview' && previewPack && (
          <div className="px-5 sm:px-6 py-4 border-t border-border shrink-0 flex items-center justify-between gap-3 bg-surface">
            {mixMap.has(previewPack.slug) ? (
              <>
                <button
                  type="button"
                  onClick={() => handleRemovePreviewPack(previewPack)}
                  className="btn-ghost px-3 h-11 text-sm text-danger cursor-pointer whitespace-nowrap"
                >
                  Remove from mix
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewPack(null);
                    setView('mix');
                  }}
                  className="btn-primary px-5 h-11 text-sm inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  Your mix
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewPack(null);
                    setView('browse');
                  }}
                  className="btn-ghost px-3 h-11 text-sm cursor-pointer whitespace-nowrap"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={
                    previewPack.status === 'coming_soon' ||
                    previewPack.questionCount === 0 ||
                    !canAddNewPack
                  }
                  onClick={() => handleAddPreviewPackToMix(previewPack)}
                  className="btn-primary px-5 h-11 text-sm inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Add to mix
                </button>
              </>
            )}
          </div>
        )}

        {view === 'mix' && (
          <div className="border-t border-border shrink-0 bg-surface">
            <div className="w-full h-1 bg-surface-2 overflow-hidden" aria-hidden="true">
              <div
                className="h-full bg-progress-grad transition-all duration-200"
                style={{ width: `${fillPct}%` }}
              />
            </div>
            <div className="px-5 sm:px-6 py-4 space-y-3">
              <div className="space-y-0.5">
                <p
                  className={`text-sm font-semibold tabular-nums ${
                    mixTotal > MIX_MAX_QUESTIONS ? 'text-danger' : 'text-text'
                  }`}
                >
                  {renderTotalLine()}
                </p>
                {mixTotal < MIX_MIN_QUESTIONS && (
                  <p className="text-xs text-muted">Add at least {MIX_MIN_QUESTIONS} to start.</p>
                )}
                {mixTotal === MIX_MAX_QUESTIONS && (
                  <p className="text-xs text-muted">
                    That&apos;s the max — {MIX_MAX_QUESTIONS} questions.
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={!canDraw}
                onClick={handleDrawRound}
                className="btn-primary w-full h-12 text-sm inline-flex items-center justify-center gap-2 cursor-pointer tabular-nums"
              >
                {canDraw ? (
                  <>
                    Draw {mixTotal} questions
                    <ArrowRight className="w-4 h-4" />
                  </>
                ) : (
                  `Draw questions (needs ${MIX_MIN_QUESTIONS}–${MIX_MAX_QUESTIONS})`
                )}
              </button>
            </div>
          </div>
        )}

        {view === 'drawn' && (
          <div className="px-5 sm:px-6 py-4 border-t border-border shrink-0 bg-surface space-y-2.5">
            {drawnTotal > 0 && drawnTotal < MIX_MIN_QUESTIONS && (
              <p className="text-xs font-medium text-danger tabular-nums">
                Total: {drawnTotal} {drawnTotal === 1 ? 'question' : 'questions'} · add at least{' '}
                {MIX_MIN_QUESTIONS - drawnTotal} more in Edit mix.
              </p>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={drawnGroups.length === 0}
                onClick={handleReshuffle}
                className="btn-secondary h-11 text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <ArrowUpDown className="w-4 h-4" />
                Reshuffle
              </button>
              <button
                type="button"
                onClick={handleEditMixFromDrawn}
                className="btn-secondary h-11 text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                Edit mix
              </button>
            </div>

            <button
              type="button"
              disabled={!canStartDrawn}
              onClick={() => handleCommitDrawn('start')}
              className="btn-primary w-full h-12 text-sm inline-flex items-center justify-center gap-2 cursor-pointer tabular-nums"
            >
              Start room
              <ArrowRight className="w-4 h-4" />
            </button>

            {drawnGroups.length > 0 && (
              <button
                type="button"
                onClick={() => handleCommitDrawn('save')}
                className="btn-ghost w-full h-8 text-xs cursor-pointer"
              >
                Save draft to setup first (change title, teams, or timer)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
