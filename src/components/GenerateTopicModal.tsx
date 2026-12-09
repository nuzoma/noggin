import { useState } from 'react';
import { ArrowLeft, Check, Minus, Plus, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { generateQuestions } from '../lib/api';
import type { QuestionInput } from '../shared/types';

interface GenerateTopicModalProps {
  currentCount: number;
  maxQuestions: number;
  onApply: (generated: QuestionInput[], topic: string, mode: 'append' | 'replace') => void;
  onClose: () => void;
}

const COUNT_PRESETS = [10, 15, 20, 30, 50];
const TOPIC_IDEAS = ['NYSC Camp', '2000s Afrobeats', 'World Capitals', '90s Movies'];
const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export function GenerateTopicModal({
  currentCount,
  maxQuestions,
  onApply,
  onClose,
}: GenerateTopicModalProps) {
  const [topic, setTopic] = useState('');
  const [vibe, setVibe] = useState('');
  const [count, setCount] = useState<number>(() => {
    const remaining = maxQuestions - currentCount;
    if (currentCount > 0 && remaining >= 10 && remaining < 15) return remaining;
    return 15;
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<QuestionInput[] | null>(null);
  const [applyMode, setApplyMode] = useState<'append' | 'replace'>(
    currentCount === 0 || currentCount + count > maxQuestions ? 'replace' : 'append',
  );

  const clampCount = (next: number) => Math.max(10, Math.min(maxQuestions, Math.round(next)));

  const handleGenerate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanTopic = topic.trim();
    if (cleanTopic.length < 2) {
      setError('Enter a topic first (at least 2 characters).');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const items = await generateQuestions({
        topic: cleanTopic,
        count,
        vibe: vibe.trim() || undefined,
      });
      setDrafts(items);
      if (currentCount > 0 && currentCount + items.length > maxQuestions) {
        setApplyMode('replace');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not generate questions right now. Try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveDraft = (idx: number) => {
    setDrafts((prev) => {
      if (!prev) return prev;
      const next = prev.slice();
      next.splice(idx, 1);
      return next;
    });
  };

  const handleCycleCorrect = (qIdx: number, optIdx: number) => {
    setDrafts((prev) => {
      if (!prev) return prev;
      return prev.map((q, i) => (i === qIdx ? { ...q, correctIndex: optIdx } : q));
    });
  };

  const handleConfirmApply = () => {
    if (!drafts || drafts.length === 0) return;
    if (applyMode === 'append' && currentCount + drafts.length > maxQuestions) {
      setError(
        `Adding ${drafts.length} would exceed ${maxQuestions} questions. Trim ${currentCount + drafts.length - maxQuestions} or switch to Replace.`,
      );
      return;
    }
    onApply(drafts, topic.trim(), currentCount === 0 ? 'replace' : applyMode);
  };

  const appendOverLimit =
    drafts !== null &&
    currentCount > 0 &&
    applyMode === 'append' &&
    currentCount + drafts.length > maxQuestions;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Generate questions from a topic"
    >
      <div className="bg-surface rounded-2xl border border-border w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden min-w-0">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {drafts !== null && (
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setDrafts(null);
                  setError(null);
                }}
                aria-label="Back to topic setup"
                className="btn-secondary w-8 h-8 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="font-display font-semibold text-lg sm:text-xl text-text truncate">
                {drafts === null ? 'Generate by topic' : `Review · ${drafts.length} questions`}
              </h2>
              {drafts !== null && (
                <p className="text-xs text-muted truncate">Topic: {topic.trim()}</p>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Close topic generator"
            className="btn-secondary w-9 h-9 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {drafts === null ? (
          <form onSubmit={handleGenerate} className="p-6 space-y-5 overflow-y-auto">
            <div className="space-y-2">
              <label htmlFor="ai-topic-input" className="field-label block">
                Topic
              </label>
              <input
                id="ai-topic-input"
                type="text"
                autoFocus
                maxLength={100}
                disabled={loading}
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value);
                  setError(null);
                }}
                placeholder="e.g. NYSC Camp, Afrobeats 2010–2020, Premier League"
                className="w-full h-12 rounded-[14px] border border-border focus:border-accent focus:outline-none px-4 text-base bg-bg text-text placeholder:text-faint"
              />
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs text-muted">
                <span>Try:</span>
                {TOPIC_IDEAS.map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setTopic(idea);
                      setError(null);
                    }}
                    className="px-2.5 py-1 rounded-[9px] bg-surface-2 hover:bg-border/60 text-text font-medium cursor-pointer transition-colors"
                  >
                    {idea}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="ai-vibe-input" className="field-label block">
                Angle or difficulty <span className="text-faint font-normal">(optional)</span>
              </label>
              <input
                id="ai-vibe-input"
                type="text"
                maxLength={120}
                disabled={loading}
                value={vibe}
                onChange={(e) => setVibe(e.target.value)}
                placeholder="e.g. inside jokes, rapid-fire crowd pleasers, tricky deep cuts"
                className="w-full h-11 rounded-[14px] border border-border focus:border-accent focus:outline-none px-4 text-sm bg-bg text-text placeholder:text-faint"
              />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="field-label">Number of questions</span>
                <span className="font-mono text-xs text-muted tabular-nums">10–{maxQuestions}</span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-[12px] bg-surface-2">
                  {COUNT_PRESETS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={loading}
                      onClick={() => setCount(n)}
                      className={`px-3 py-1.5 rounded-[9px] font-mono text-xs font-semibold tabular-nums cursor-pointer transition-colors ${
                        count === n ? 'bg-accent text-on-accent' : 'text-muted hover:text-text'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>

                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    disabled={loading || count <= 10}
                    onClick={() => setCount((c) => clampCount(c - 1))}
                    aria-label="Decrease question count"
                    className="btn-secondary w-9 h-9 flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono font-bold text-base tabular-nums w-8 text-center">
                    {count}
                  </span>
                  <button
                    type="button"
                    disabled={loading || count >= maxQuestions}
                    onClick={() => setCount((c) => clampCount(c + 1))}
                    aria-label="Increase question count"
                    className="btn-secondary w-9 h-9 flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {error && (
              <p className="text-sm font-medium text-danger" role="alert">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={loading}
                onClick={onClose}
                className="btn-ghost px-4 h-11 text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || topic.trim().length < 2}
                className="btn-primary inline-flex items-center gap-2 px-5 h-11 text-sm cursor-pointer tabular-nums"
              >
                <Sparkles className={`w-4 h-4 ${loading ? 'animate-pulse' : ''}`} />
                {loading ? `Writing ${count} questions…` : `Generate ${count} questions`}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto divide-y divide-border px-6 py-2">
              {drafts.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <p className="text-sm text-muted">You removed all generated questions.</p>
                  <button
                    type="button"
                    onClick={() => handleGenerate()}
                    className="btn-secondary inline-flex items-center gap-1.5 px-4 h-10 text-sm cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Regenerate batch
                  </button>
                </div>
              ) : (
                drafts.map((q, qIdx) => (
                  <div key={qIdx} className="py-3.5 space-y-2 min-w-0">
                    <div className="flex items-start justify-between gap-3 min-w-0">
                      <div className="flex items-baseline gap-2.5 min-w-0 flex-1">
                        <span className="font-mono text-xs text-faint tabular-nums w-5 shrink-0">
                          {qIdx + 1}.
                        </span>
                        <p className="font-display font-medium text-sm text-text leading-snug break-words">
                          {q.prompt}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveDraft(qIdx)}
                        aria-label={`Remove question ${qIdx + 1}`}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-faint hover:text-danger hover:bg-danger-soft/60 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="pl-[30px] grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {q.options.map((opt, optIdx) => {
                        const isCorrect = q.correctIndex === optIdx;
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            onClick={() => handleCycleCorrect(qIdx, optIdx)}
                            title="Tap to change right answer"
                            className={`px-2.5 py-1.5 rounded-[10px] border text-left text-xs flex items-center gap-2 min-w-0 transition-colors cursor-pointer ${
                              isCorrect
                                ? 'border-success bg-success-soft/50 text-text font-medium'
                                : 'border-border bg-bg text-muted hover:text-text'
                            }`}
                          >
                            <span
                              className={`w-4 h-4 rounded-full inline-flex items-center justify-center text-[10px] font-bold shrink-0 ${
                                isCorrect
                                  ? 'bg-success text-on-accent'
                                  : `opt-badge-${optIdx % 4}`
                              }`}
                            >
                              {isCorrect ? (
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                              ) : (
                                OPTION_LETTERS[optIdx]
                              )}
                            </span>
                            <span className="truncate">{opt}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="px-6 py-4 border-t border-border bg-surface space-y-3 shrink-0">
              {error && (
                <p className="text-xs font-medium text-danger" role="alert">
                  {error}
                </p>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleGenerate()}
                    className="btn-secondary inline-flex items-center gap-1.5 px-3.5 h-10 text-xs cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    {loading ? 'Regenerating…' : 'Regenerate'}
                  </button>

                  {currentCount > 0 && (
                    <div className="inline-flex items-center gap-1 p-1 rounded-[11px] bg-surface-2">
                      <button
                        type="button"
                        onClick={() => {
                          setApplyMode('append');
                          setError(null);
                        }}
                        className={`px-2.5 py-1 rounded-[8px] text-xs font-medium cursor-pointer ${
                          applyMode === 'append'
                            ? 'bg-accent text-on-accent'
                            : 'text-muted hover:text-text'
                        }`}
                      >
                        Add ({currentCount}+{drafts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setApplyMode('replace');
                          setError(null);
                        }}
                        className={`px-2.5 py-1 rounded-[8px] text-xs font-medium cursor-pointer ${
                          applyMode === 'replace'
                            ? 'bg-accent text-on-accent'
                            : 'text-muted hover:text-text'
                        }`}
                      >
                        Replace all
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={loading || drafts.length === 0 || appendOverLimit}
                  onClick={handleConfirmApply}
                  className="btn-primary px-5 h-11 text-sm cursor-pointer tabular-nums whitespace-nowrap"
                >
                  {currentCount === 0 || applyMode === 'replace'
                    ? `Use ${drafts.length} questions`
                    : `Add ${drafts.length} to round`}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
