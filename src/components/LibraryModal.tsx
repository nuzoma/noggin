import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import {
  LIBRARY_CATEGORIES,
  LIVE_PACK_COUNT,
  getCategoryPackStats,
  getDifficultyLabel,
  getPacksForCategory,
  type LibraryCategory,
  type LibraryPack,
} from '../shared/library';
import type { QuestionInput } from '../shared/types';

interface LibraryModalProps {
  currentQuestionCount: number;
  maxQuestions: number;
  onMergeQuestions: (incoming: QuestionInput[], packTitle: string) => void;
  onClose: () => void;
}

type LibraryView = 'categories' | 'packs' | 'preview' | 'pick';

export function LibraryModal({
  currentQuestionCount,
  maxQuestions,
  onMergeQuestions,
  onClose,
}: LibraryModalProps) {
  const [view, setView] = useState<LibraryView>('categories');
  const [selectedCategory, setSelectedCategory] = useState<LibraryCategory | null>(null);
  const [selectedPack, setSelectedPack] = useState<LibraryPack | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [presetTimeSec, setPresetTimeSec] = useState<'default' | number>('default');

  const [comingSoonCategory, setComingSoonCategory] = useState<LibraryCategory | null>(null);
  const [comingSoonPack, setComingSoonPack] = useState<LibraryPack | null>(null);

  const [pendingMerge, setPendingMerge] = useState<{
    questions: QuestionInput[];
    packTitle: string;
  } | null>(null);
  const [capErrorTotal, setCapErrorTotal] = useState<number | null>(null);

  const categoryPacks = useMemo(
    () => (selectedCategory ? getPacksForCategory(selectedCategory.slug) : []),
    [selectedCategory],
  );

  const isAtMax = currentQuestionCount >= maxQuestions;

  const applyTimerOverride = (items: QuestionInput[]): QuestionInput[] =>
    presetTimeSec === 'default'
      ? items
      : items.map((q) => ({ ...q, timeLimitSec: presetTimeSec }));

  const requestMerge = (rawItems: QuestionInput[], packTitle: string) => {
    const incoming = applyTimerOverride(rawItems);
    if (incoming.length === 0) return;

    const total = currentQuestionCount + incoming.length;
    if (total > maxQuestions) {
      setCapErrorTotal(total);
      return;
    }

    if (currentQuestionCount === 0) {
      onMergeQuestions(incoming, packTitle);
      onClose();
      return;
    }

    setPendingMerge({ questions: incoming, packTitle });
  };

  const togglePickIndex = (idx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  const handleOpenCategory = (cat: LibraryCategory) => {
    if (cat.status === 'coming_soon') {
      setComingSoonCategory(cat);
      return;
    }
    setSelectedCategory(cat);
    setView('packs');
  };

  const handleOpenPack = (pack: LibraryPack) => {
    if (pack.status === 'coming_soon') {
      setComingSoonPack(pack);
      return;
    }
    setSelectedPack(pack);
    setSelectedIndices(new Set());
    setView('preview');
  };

  const handleBack = () => {
    if (view === 'pick') {
      setView('preview');
    } else if (view === 'preview') {
      setSelectedPack(null);
      setView('packs');
    } else if (view === 'packs') {
      setSelectedCategory(null);
      setView('categories');
    } else {
      onClose();
    }
  };

  const backLabel =
    view === 'pick'
      ? 'preview'
      : view === 'preview'
        ? (selectedCategory?.name.toLowerCase() ?? 'packs')
        : view === 'packs'
          ? 'library'
          : 'back';

  const pickedQuestions: QuestionInput[] = selectedPack
    ? selectedPack.questions.filter((_, idx) => selectedIndices.has(idx))
    : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="The library"
    >
      <div className="bg-surface rounded-2xl border border-border w-full max-w-2xl h-[min(90vh,760px)] max-h-[92vh] flex flex-col p-5 sm:p-6 gap-4 min-w-0">
        {/* Top bar */}
        <div className="flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-1">
            <button
              type="button"
              onClick={handleBack}
              className="btn-ghost inline-flex items-center gap-1.5 text-sm -ml-1.5 px-1.5 py-0.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {backLabel}
            </button>

            {view === 'categories' && (
              <>
                <h2 className="font-display font-semibold text-[26px] sm:text-[28px] leading-tight text-text">
                  The library
                </h2>
                <p className="text-sm text-muted">
                  Find a pack for any group. Mix and match, or start from scratch.
                </p>
                <p className="text-xs text-faint tabular-nums">
                  {LIVE_PACK_COUNT} packs live. More on the way.
                </p>
              </>
            )}

            {view === 'packs' && selectedCategory && (
              <h2 className="font-display font-semibold text-[26px] sm:text-[28px] leading-tight text-text">
                {selectedCategory.name}
              </h2>
            )}

            {view === 'preview' && selectedPack && (
              <>
                <h2 className="font-display font-semibold text-[24px] sm:text-[28px] leading-tight text-text truncate">
                  {selectedPack.title}
                </h2>
                <p className="text-sm text-faint tabular-nums">
                  {selectedPack.questionCount} questions · ~{selectedPack.estimated_minutes} min ·{' '}
                  {getDifficultyLabel(selectedPack.difficulty)}
                  {selectedPack.scoring === 'majority' ? ' · Majority rules' : ''}
                </p>
              </>
            )}

            {view === 'pick' && selectedPack && (
              <>
                <h2 className="font-display font-semibold text-[26px] sm:text-[28px] leading-tight text-text">
                  Pick questions
                </h2>
                <p className="text-sm text-muted tabular-nums">
                  {selectedIndices.size} selected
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

        {/* FLOW 1: CATEGORY GRID */}
        {view === 'categories' && (
          <div className="overflow-y-auto flex-1 min-h-0 pr-0.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {LIBRARY_CATEGORIES.map((cat) => {
                const stats = getCategoryPackStats(cat.slug);
                const isSoon = cat.status === 'coming_soon';
                return (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => handleOpenCategory(cat)}
                    className={`rounded-2xl border border-border bg-surface p-5 text-left flex flex-col gap-3 transition-colors cursor-pointer ${
                      isSoon ? 'opacity-60' : 'card--interactive'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 w-full">
                      <span className="text-2xl leading-none" aria-hidden="true">
                        {cat.emoji}
                      </span>
                      {isSoon && <span className="field-label">SOON</span>}
                    </div>
                    <div className="space-y-0.5">
                      <p className="font-display font-semibold text-base text-text">
                        {cat.name}
                      </p>
                      <p className="text-sm text-faint tabular-nums">
                        {stats.total} {stats.total === 1 ? 'pack' : 'packs'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* FLOW 2: PACK LIST */}
        {view === 'packs' && selectedCategory && (
          <div className="overflow-y-auto flex-1 min-h-0">
            {categoryPacks.length === 0 ? (
              <div className="py-12 text-center">
                <p className="text-sm text-muted">
                  Nothing live here yet. Try another category.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border border-t border-b border-border">
                {categoryPacks.map((pack) => {
                  const isSoon = pack.status === 'coming_soon';
                  return (
                    <button
                      key={pack.slug}
                      type="button"
                      onClick={() => handleOpenPack(pack)}
                      className="w-full min-h-[72px] py-3.5 px-1 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-surface-2/40 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p
                          className={`font-display font-medium text-base text-text truncate ${
                            isSoon ? 'opacity-40' : ''
                          }`}
                        >
                          {pack.title}
                        </p>
                        <p className="text-sm text-faint tabular-nums truncate">
                          {pack.questionCount} questions · ~{pack.estimated_minutes} min ·{' '}
                          {getDifficultyLabel(pack.difficulty)}
                          {pack.scoring === 'majority' ? ' · Majority' : ''}
                        </p>
                      </div>
                      {isSoon && <span className="field-label shrink-0">SOON</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* FLOW 3: PACK PREVIEW */}
        {view === 'preview' && selectedPack && (
          <>
            <div className="overflow-y-auto flex-1 min-h-0 space-y-4 pr-1">
              {selectedPack.description && (
                <p className="text-sm text-muted leading-relaxed">{selectedPack.description}</p>
              )}

              {/* Compact Timer for pack bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl bg-surface-2 border border-border px-3.5 py-3 min-w-0">
                <div className="min-w-0">
                  <p className="field-label">Timer</p>
                  <p className="text-xs text-muted">
                    {presetTimeSec === 'default'
                      ? 'Built-in pace'
                      : `All set to ${presetTimeSec}s`}
                  </p>
                </div>
                <div className="w-full sm:w-auto grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-[12px] bg-surface border border-border min-w-0">
                  <button
                    type="button"
                    onClick={() => setPresetTimeSec('default')}
                    className={`px-2.5 py-1.5 sm:py-1 rounded-[8px] text-xs font-medium text-center transition-colors cursor-pointer whitespace-nowrap min-w-0 ${
                      presetTimeSec === 'default'
                        ? 'bg-accent text-on-accent'
                        : 'text-muted hover:text-text'
                    }`}
                  >
                    Pack pace
                  </button>
                  {[5, 10, 15, 20, 30].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setPresetTimeSec(sec)}
                      className={`px-2 py-1.5 sm:py-1 rounded-[8px] text-xs font-mono font-medium text-center tabular-nums transition-colors cursor-pointer whitespace-nowrap min-w-0 ${
                        presetTimeSec === sec
                          ? 'bg-accent text-on-accent'
                          : 'text-muted hover:text-text'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="field-label">PREVIEW</span>
                  {isAtMax && (
                    <span className="text-xs text-danger tabular-nums">
                      Draft full ({currentQuestionCount} / {maxQuestions})
                    </span>
                  )}
                </div>

                <div className="divide-y divide-border border-t border-b border-border">
                  {selectedPack.questions.map((q, idx) => (
                    <div key={idx} className="py-3 flex items-baseline gap-3 text-sm">
                      <span className="font-mono text-xs text-faint tabular-nums w-6 shrink-0">
                        {idx + 1}
                      </span>
                      <p className="text-text leading-snug">{q.prompt}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="shrink-0 flex flex-col-reverse sm:flex-row gap-2.5 pt-3 border-t border-border">
              <button
                type="button"
                disabled={selectedPack.status === 'coming_soon' || isAtMax}
                onClick={() => {
                  setSelectedIndices(new Set());
                  setView('pick');
                }}
                className="btn-secondary sm:flex-1 h-[52px] text-base cursor-pointer"
              >
                Pick questions
              </button>
              <button
                type="button"
                disabled={selectedPack.status === 'coming_soon' || isAtMax}
                onClick={() => requestMerge(selectedPack.questions, selectedPack.title)}
                className="btn-primary sm:flex-1 h-[52px] text-base flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Add all {selectedPack.questionCount}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </>
        )}

        {/* FLOW 4: PICK QUESTIONS */}
        {view === 'pick' && selectedPack && (
          <>
            <div className="overflow-y-auto flex-1 min-h-0 divide-y divide-border border-t border-b border-border">
              {selectedPack.questions.map((q, idx) => {
                const checked = selectedIndices.has(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => togglePickIndex(idx)}
                    className="w-full min-h-[64px] py-3 px-1 flex items-center gap-3.5 text-left cursor-pointer hover:bg-surface-2/40 transition-colors"
                  >
                    <span
                      className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                        checked
                          ? 'bg-accent border-accent text-on-accent'
                          : 'border-border bg-surface'
                      }`}
                      aria-hidden="true"
                    >
                      {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
                    </span>
                    <span className="font-mono text-xs text-faint tabular-nums w-5 shrink-0">
                      {idx + 1}
                    </span>
                    <span className="text-sm text-text leading-snug flex-1 min-w-0">
                      {q.prompt}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="shrink-0 pt-2 border-t border-border">
              <button
                type="button"
                disabled={selectedIndices.size === 0 || isAtMax}
                onClick={() => requestMerge(pickedQuestions, selectedPack.title)}
                className="btn-primary w-full h-[52px] text-base flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Add {selectedIndices.size} selected</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </div>

      {/* Coming Soon Category Modal */}
      {comingSoonCategory && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={comingSoonCategory.name}
        >
          <div className="bg-surface rounded-2xl border border-border max-w-sm w-full p-6 space-y-4">
            <p className="field-label">{comingSoonCategory.name}</p>
            <h3 className="font-display font-semibold text-xl text-text">
              Still in the works.
            </h3>
            <p className="text-sm text-muted leading-relaxed">
              We&apos;re putting the finishing touches on this one. Check back soon — or browse
              what&apos;s already live.
            </p>
            <button
              type="button"
              onClick={() => setComingSoonCategory(null)}
              className="btn-primary w-full h-12 text-sm cursor-pointer"
            >
              Browse live categories
            </button>
          </div>
        </div>
      )}

      {/* Coming Soon Pack Modal */}
      {comingSoonPack && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={comingSoonPack.title}
        >
          <div className="bg-surface rounded-2xl border border-border max-w-sm w-full p-6 space-y-4">
            <p className="field-label">{comingSoonPack.title}</p>
            <h3 className="font-display font-semibold text-xl text-text">
              Almost ready.
            </h3>
            <p className="text-sm text-muted leading-relaxed">
              This pack is still being written. Check back soon.
            </p>
            <button
              type="button"
              onClick={() => setComingSoonPack(null)}
              className="btn-primary w-full h-12 text-sm cursor-pointer"
            >
              Back to {selectedCategory?.name ?? 'library'}
            </button>
          </div>
        </div>
      )}

      {/* Merge Confirmation Modal */}
      {pendingMerge && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm adding questions"
        >
          <div className="bg-surface rounded-2xl border border-border max-w-sm w-full p-6 space-y-4">
            <h3 className="font-display font-semibold text-xl text-text tabular-nums">
              You&apos;ve got {currentQuestionCount} questions.
            </h3>
            <p className="text-sm text-muted leading-relaxed tabular-nums">
              Adding {pendingMerge.questions.length} more makes{' '}
              {currentQuestionCount + pendingMerge.questions.length}. Add them?
            </p>
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setPendingMerge(null)}
                className="btn-secondary flex-1 h-11 text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const merge = pendingMerge;
                  setPendingMerge(null);
                  onMergeQuestions(merge.questions, merge.packTitle);
                  onClose();
                }}
                className="btn-primary flex-1 h-11 text-sm cursor-pointer tabular-nums"
              >
                Add {pendingMerge.questions.length}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cap Enforcement Modal (50 max) */}
      {capErrorTotal !== null && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Maximum question cap reached"
        >
          <div className="bg-surface rounded-2xl border border-border max-w-sm w-full p-6 space-y-4">
            <h3 className="font-display font-semibold text-xl text-text">Max reached</h3>
            <p className="text-sm text-muted leading-relaxed tabular-nums">
              That&apos;d take you to {capErrorTotal} — the max is {maxQuestions}. Pick fewer, or
              clear your draft first.
            </p>
            <button
              type="button"
              onClick={() => setCapErrorTotal(null)}
              className="btn-primary w-full h-11 text-sm cursor-pointer"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
