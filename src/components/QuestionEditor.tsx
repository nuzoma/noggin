import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Pencil,
  Plus,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import {
  PRESET_PACKS,
  TEXT_FORMAT_SPEC_EXAMPLE,
  parseQuestionsInput,
  type PresetPack,
} from '../shared/presets';
import type { Question, QuestionInput } from '../shared/types';

interface QuestionEditorProps {
  title: string;
  questions: Question[];
  onTitleChange: (nextTitle: string) => void;
  onChange: (next: QuestionInput[]) => void;
  onOpenLobby: () => void;
}

interface PresetCategory {
  id: string;
  emoji: string;
  title: string;
  packIds: string[];
}

const PRESET_CATEGORIES: PresetCategory[] = [
  {
    id: 'everyday',
    emoji: '🎯',
    title: 'Everyday & Mix',
    packIds: ['living-room-mix', 'kitchen-food', 'fast-odd', 'everyday-oddities'],
  },
  {
    id: 'world',
    emoji: '🌍',
    title: 'World & History',
    packIds: ['world-places', 'history-makers'],
  },
  {
    id: 'culture',
    emoji: '🎬',
    title: 'Screen & Sport',
    packIds: ['screen-sound', 'sports-games'],
  },
  {
    id: 'science',
    emoji: '🔬',
    title: 'Science & Wild',
    packIds: ['weird-science', 'nature-wild'],
  },
  {
    id: 'bible',
    emoji: '📖',
    title: 'Bible & Scripture',
    packIds: ['bible-basics', 'parables-letters'],
  },
];

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const MIN_QUESTIONS = 10;
const MAX_QUESTIONS = 50;

function estimateMinutes(questions: QuestionInput[]): number {
  const totalSec = questions.reduce((sum, q) => sum + (q.timeLimitSec ?? 20) + 6, 0);
  return Math.max(1, Math.round(totalSec / 60));
}

export function QuestionEditor({
  title,
  questions,
  onTitleChange,
  onChange,
  onOpenLobby,
}: QuestionEditorProps) {
  const [roundTitle, setRoundTitle] = useState(title);
  const [showComposer, setShowComposer] = useState(() => questions.length === 0);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [prompt, setPrompt] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [correctIndex, setCorrectIndex] = useState<number | null>(null);
  const [timeLimitSec, setTimeLimitSec] = useState(20);
  const [formError, setFormError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  const [showPresetsModal, setShowPresetsModal] = useState(false);
  const [presetCategoryId, setPresetCategoryId] = useState<string | null>(null);
  const [previewPackId, setPreviewPackId] = useState<string | null>(null);
  const [presetTimeSec, setPresetTimeSec] = useState<'default' | number>('default');

  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const composerRef = useRef<HTMLFormElement | null>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setRoundTitle(title);
  }, [title]);

  const toInputs = (list: Question[]): QuestionInput[] =>
    list.map((q) => ({
      prompt: q.prompt,
      options: q.options,
      correctIndex: q.correctIndex,
      timeLimitSec: q.timeLimitSec,
    }));

  const resetForm = () => {
    setEditingIndex(null);
    setPrompt('');
    setOptions(['', '']);
    setCorrectIndex(null);
    setTimeLimitSec(20);
    setFormError(null);
  };

  const focusComposer = () => {
    requestAnimationFrame(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      promptRef.current?.focus();
    });
  };

  const handleOpenComposer = () => {
    resetForm();
    setShowComposer(true);
    focusComposer();
  };

  const handleEditClick = (idx: number) => {
    const q = questions[idx];
    if (!q) return;
    setEditingIndex(idx);
    setPrompt(q.prompt);
    setOptions(q.options.length >= 2 ? [...q.options] : ['', '']);
    setCorrectIndex(q.correctIndex);
    setTimeLimitSec(q.timeLimitSec);
    setFormError(null);
    setShowComposer(true);
    focusComposer();
  };

  const handleAddOptionField = () => {
    if (options.length < 4) {
      setOptions([...options, '']);
    }
  };

  const handleSaveQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    setStartError(null);

    if (editingIndex === null && questions.length >= MAX_QUESTIONS) {
      setFormError(`That's the max — ${MAX_QUESTIONS} questions per round. Trim one to add another.`);
      return;
    }

    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) {
      setFormError('Write a question prompt first.');
      return;
    }

    const kept: { text: string; wasSelected: boolean }[] = [];
    options.forEach((opt, i) => {
      const t = opt.trim();
      if (t.length > 0) {
        kept.push({ text: t, wasSelected: i === correctIndex });
      }
    });

    if (kept.length < 2) {
      setFormError('Give people at least two options to pick from.');
      return;
    }

    const mappedCorrect = kept.findIndex((k) => k.wasSelected);
    if (mappedCorrect === -1) {
      setFormError('This question needs a correct answer picked before you can save it.');
      return;
    }

    const newItem: QuestionInput = {
      prompt: cleanPrompt,
      options: kept.map((k) => k.text),
      correctIndex: mappedCorrect,
      timeLimitSec,
    };

    const current = toInputs(questions);
    if (editingIndex !== null && current[editingIndex]) {
      current[editingIndex] = newItem;
    } else {
      current.push(newItem);
    }

    onChange(current);
    resetForm();
  };

  const handleDelete = (idx: number) => {
    const current = toInputs(questions);
    current.splice(idx, 1);
    onChange(current);
    if (editingIndex === idx) resetForm();
    if (current.length === 0) setShowComposer(true);
    setStartError(null);
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= questions.length) return;
    const current = toInputs(questions);
    const [item] = current.splice(idx, 1);
    current.splice(target, 0, item);
    onChange(current);
    if (editingIndex === idx) setEditingIndex(target);
  };

  const handleShuffleQuestions = () => {
    if (questions.length < 2) return;
    const indexed = toInputs(questions).map((q, origIdx) => ({ q, origIdx }));
    for (let i = indexed.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
    }
    if (indexed.every((item, idx) => item.origIdx === idx)) {
      [indexed[0], indexed[1]] = [indexed[1], indexed[0]];
    }
    onChange(indexed.map((item) => item.q));
    if (editingIndex !== null) {
      const nextIdx = indexed.findIndex((item) => item.origIdx === editingIndex);
      setEditingIndex(nextIdx >= 0 ? nextIdx : null);
    }
  };

  const handleImportSubmit = () => {
    const result = parseQuestionsInput(importText);
    if (result.errors.length > 0) {
      setImportErrors(result.errors);
      return;
    }

    const current = toInputs(questions);
    const combined =
      importMode === 'replace' ? result.questions : [...current, ...result.questions];

    if (combined.length > MAX_QUESTIONS) {
      setImportErrors([
        `That's the max — ${MAX_QUESTIONS} questions per round. Trim one to add another.`,
      ]);
      return;
    }

    onChange(combined);
    setImportText('');
    setImportErrors([]);
    setStartError(null);
    setShowImportModal(false);
  };

  const handleApplyPreset = (pack: PresetPack, mode: 'replace' | 'append') => {
    const presetQuestions: QuestionInput[] =
      presetTimeSec === 'default'
        ? pack.questions
        : pack.questions.map((q) => ({ ...q, timeLimitSec: presetTimeSec }));
    const current = toInputs(questions);
    const next = mode === 'replace' ? presetQuestions : [...current, ...presetQuestions];
    if (next.length > MAX_QUESTIONS) {
      setStartError(
        `Adding ${presetQuestions.length} would pass the ${MAX_QUESTIONS}-question max. Replace or trim first.`,
      );
      setShowPresetsModal(false);
      return;
    }
    onChange(next);
    if (
      mode === 'replace' &&
      (!roundTitle.trim() ||
        roundTitle.trim().toLowerCase() === 'untitled round' ||
        roundTitle.trim().toLowerCase() === 'untitled house round')
    ) {
      setRoundTitle(pack.title);
      onTitleChange(pack.title);
    }
    setPresetCategoryId(null);
    setPreviewPackId(null);
    setShowPresetsModal(false);
    resetForm();
    setShowComposer(false);
    setStartError(null);
  };

  const handleApplyAllTimers = (sec: number) => {
    if (questions.length === 0) return;
    onChange(
      toInputs(questions).map((q) => ({
        ...q,
        timeLimitSec: sec,
      })),
    );
    if (editingIndex !== null) {
      setTimeLimitSec(sec);
    }
  };

  const handleTryOpenLobby = () => {
    if (questions.length < MIN_QUESTIONS) {
      setStartError(
        `You need at least ${MIN_QUESTIONS} questions to start (currently ${questions.length}).`,
      );
      return;
    }
    setStartError(null);
    onOpenLobby();
  };

  const openPresetsLibrary = () => {
    setPresetCategoryId(null);
    setPreviewPackId(null);
    setShowPresetsModal(true);
  };

  const canStart = questions.length >= MIN_QUESTIONS;
  const countStatus =
    questions.length < MIN_QUESTIONS
      ? `${questions.length} of ${MIN_QUESTIONS} min`
      : `${questions.length} of ${MAX_QUESTIONS} · Ready`;

  const selectedCategory = presetCategoryId
    ? PRESET_CATEGORIES.find((c) => c.id === presetCategoryId) ?? null
    : null;
  const categoryPacks = selectedCategory
    ? PRESET_PACKS.filter((p) => selectedCategory.packIds.includes(p.id))
    : PRESET_PACKS;
  const previewPack = previewPackId
    ? PRESET_PACKS.find((p) => p.id === previewPackId) ?? null
    : null;

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 sm:py-10 space-y-8 min-w-0">
      {/* Streamlined Setup Bar */}
      <div className="pb-6 border-b border-border flex flex-col lg:flex-row lg:items-end justify-between gap-5 min-w-0">
        <div className="space-y-2 flex-1 min-w-0 max-w-lg">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor="round-title" className="field-label">
              Round title
            </label>
            <span className="font-mono text-[13px] font-medium text-faint tabular-nums whitespace-nowrap">
              {countStatus}
            </span>
          </div>
          <input
            id="round-title"
            type="text"
            maxLength={60}
            value={roundTitle}
            onChange={(e) => setRoundTitle(e.target.value)}
            onBlur={() => onTitleChange(roundTitle)}
            placeholder="Untitled round"
            className="w-full min-w-0 h-12 rounded-[14px] border border-border focus:border-text bg-surface px-4 text-base font-display font-semibold text-text placeholder:text-faint focus:outline-none"
          />
          {startError && (
            <p className="text-sm font-medium text-danger" role="alert">
              {startError}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={openPresetsLibrary}
            className="btn-secondary px-5 h-[52px] text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            Preset library
          </button>
          <button
            type="button"
            onClick={() => {
              setImportErrors([]);
              setShowImportModal(true);
            }}
            className="btn-ghost px-4 h-[52px] text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            Paste a list
          </button>
          <button
            type="button"
            onClick={handleTryOpenLobby}
            className={`btn-primary inline-flex items-center gap-2 px-6 h-[52px] text-base whitespace-nowrap shrink-0 cursor-pointer ${
              !canStart ? 'opacity-60' : ''
            }`}
          >
            {canStart ? 'Start round' : 'Start round (needs 10+)'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Setup Workspace */}
      <div className={showComposer ? 'grid grid-cols-1 lg:grid-cols-12 gap-8 items-start' : 'space-y-4'}>
        {/* Left: Single Question Composer */}
        {showComposer && (
          <form
            ref={composerRef}
            onSubmit={handleSaveQuestion}
            className="lg:col-span-5 card space-y-5 min-w-0"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display font-semibold text-base text-text">
                {editingIndex !== null ? `Edit question #${editingIndex + 1}` : 'Add a question'}
              </h2>
              <div className="flex items-center gap-1">
                {(editingIndex !== null || prompt || options.some((o) => o)) && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="btn-ghost text-xs underline underline-offset-4 px-2 py-1 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                {questions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                      setShowComposer(false);
                    }}
                    aria-label="Hide question editor"
                    className="btn-ghost text-xs px-2 py-1 cursor-pointer"
                  >
                    Done
                  </button>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="question-prompt" className="field-label block mb-2">
                Question
              </label>
              <textarea
                ref={promptRef}
                id="question-prompt"
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Write your question…"
                className="w-full rounded-[14px] border border-border focus:border-text focus:outline-none px-4 py-3 text-base bg-surface text-text placeholder:text-faint resize-none"
              />
            </div>

          <div className="space-y-3 min-w-0">
            <span className="field-label block">Options — tap letter for correct</span>
            <div className="space-y-2.5 min-w-0">
              {options.map((val, idx) => {
                const isCorrect = correctIndex === idx;
                return (
                  <div key={idx} className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setCorrectIndex(idx)}
                      aria-label={`Mark option ${OPTION_LETTERS[idx]} as correct`}
                      className={`w-9 h-9 rounded-full border flex items-center justify-center font-display font-semibold text-xs shrink-0 transition-colors cursor-pointer ${
                        isCorrect
                          ? 'bg-accent border-accent text-on-accent'
                          : 'bg-surface border-border text-muted hover:border-text-faint hover:text-text'
                      }`}
                    >
                      {isCorrect ? <Check className="w-4 h-4 stroke-[2.2]" /> : OPTION_LETTERS[idx]}
                    </button>
                    <input
                      type="text"
                      value={val}
                      onChange={(e) => {
                        const next = [...options];
                        next[idx] = e.target.value;
                        setOptions(next);
                      }}
                      placeholder={`Option ${OPTION_LETTERS[idx]}`}
                      className="flex-1 min-w-0 w-full h-11 rounded-[12px] border border-border focus:border-text focus:outline-none px-3.5 text-sm bg-surface text-text placeholder:text-faint"
                    />
                  </div>
                );
              })}
            </div>

            {options.length < 4 && (
              <button
                type="button"
                onClick={handleAddOptionField}
                className="btn-ghost inline-flex items-center gap-1.5 text-sm px-1.5 py-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add option
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border">
            <div className="flex items-center gap-1 p-1 rounded-[12px] bg-surface-2 border border-border">
              {[5, 10, 15, 20, 30].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setTimeLimitSec(sec)}
                  className={`px-2 py-1 rounded-[8px] text-xs font-mono font-semibold tabular-nums transition-colors cursor-pointer ${
                    timeLimitSec === sec
                      ? 'bg-accent text-on-accent'
                      : 'text-muted hover:text-text'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>

            <button
              type="submit"
              className="btn-primary inline-flex items-center gap-1.5 px-5 h-11 text-sm cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              {editingIndex !== null ? 'Save edit' : 'Add question'}
            </button>
          </div>

          {formError && (
            <p className="text-sm font-medium text-danger" role="alert">
              {formError}
            </p>
          )}
          </form>
        )}

        {/* Right: Clean Question Queue */}
        <div className={`${showComposer ? 'lg:col-span-7' : 'w-full'} space-y-3 min-w-0`}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <div className="flex items-baseline gap-3">
              <h2 className="field-label">Question queue</h2>
              <span className="text-[13px] font-mono text-faint tabular-nums">
                {questions.length} / {MAX_QUESTIONS}
              </span>
            </div>

            {questions.length > 0 && (() => {
              const firstTimer = questions[0]?.timeLimitSec;
              const allSameTimer =
                firstTimer !== undefined && questions.every((q) => q.timeLimitSec === firstTimer);
              return (
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  {questions.length >= 2 && (
                    <button
                      type="button"
                      onClick={handleShuffleQuestions}
                      className="btn-secondary inline-flex items-center gap-1.5 px-3 h-8 text-xs cursor-pointer whitespace-nowrap"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      Shuffle
                    </button>
                  )}
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="field-label whitespace-nowrap">All timers</span>
                    <div className="flex items-center gap-0.5 p-0.5 rounded-[10px] bg-surface-2 border border-border">
                      {[5, 10, 15, 20, 30].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => handleApplyAllTimers(sec)}
                          className={`px-2 py-1 rounded-[7px] text-[12px] font-mono font-medium tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                            allSameTimer && firstTimer === sec
                              ? 'bg-accent text-on-accent'
                              : 'text-muted hover:text-text'
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {questions.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface px-6 py-12 text-center space-y-4">
              <p className="font-display font-semibold text-base text-text">No questions yet</p>
              <p className="text-sm text-muted max-w-sm mx-auto">
                Add questions on the left, paste a list, or pick a pack from the preset library.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={openPresetsLibrary}
                  className="btn-secondary px-4 h-10 text-sm cursor-pointer"
                >
                  Browse preset library
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportErrors([]);
                    setShowImportModal(true);
                  }}
                  className="btn-ghost px-4 h-10 text-sm cursor-pointer"
                >
                  Paste a list
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-surface rounded-2xl border border-border overflow-hidden divide-y divide-border">
              {questions.map((q, idx) => {
                const isEditing = editingIndex === idx;
                return (
                  <div
                    key={q.id}
                    className={`px-5 py-3.5 flex items-start justify-between gap-3 min-w-0 transition-colors ${
                      isEditing ? 'bg-surface-2' : 'hover:bg-surface-2/40'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-baseline gap-2.5 min-w-0">
                        <span className="font-mono text-xs text-faint tabular-nums shrink-0">
                          {idx + 1}.
                        </span>
                        <p className="font-display font-medium text-sm text-text leading-snug break-words">
                          {q.prompt}
                        </p>
                      </div>
                      <p className="pl-5 text-[13px] text-muted truncate">
                        <span className="font-mono tabular-nums text-faint">{q.timeLimitSec}s</span>
                        {' · '}
                        <span>
                          {OPTION_LETTERS[q.correctIndex]}. {q.options[q.correctIndex]}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleMove(idx, -1)}
                        disabled={idx === 0}
                        aria-label="Move question up"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-text disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMove(idx, 1)}
                        disabled={idx === questions.length - 1}
                        aria-label="Move question down"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-text disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditClick(idx)}
                        aria-label="Edit question"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-text cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(idx)}
                        aria-label="Delete question"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-danger cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {!showComposer && questions.length < MAX_QUESTIONS && (
            <div className="pt-2">
              <button
                type="button"
                onClick={handleOpenComposer}
                className="btn-secondary inline-flex items-center gap-2 px-5 h-11 text-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add question
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Preset Library Modal (Design System v2: Category grid -> Divider pack list -> Pack preview) */}
      {showPresetsModal && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Preset library"
        >
          <div className="bg-surface rounded-2xl border border-border w-full max-w-xl max-h-[88vh] flex flex-col p-6 gap-5 min-w-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                {(selectedCategory || previewPack) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (previewPack) {
                        setPreviewPackId(null);
                      } else {
                        setPresetCategoryId(null);
                      }
                    }}
                    className="btn-ghost inline-flex items-center gap-1.5 text-sm -ml-1.5 px-1.5 py-0.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    {previewPack ? (selectedCategory ? selectedCategory.title : 'All categories') : 'Categories'}
                  </button>
                )}
                <h2 className="font-display font-semibold text-xl text-text">
                  {previewPack
                    ? previewPack.title
                    : selectedCategory
                      ? selectedCategory.title
                      : 'Preset library'}
                </h2>
                <p className="text-sm text-muted">
                  {previewPack
                    ? `${previewPack.questions.length} questions · ~${estimateMinutes(previewPack.questions)} min`
                    : selectedCategory
                      ? `${categoryPacks.length} packs · Tap any pack to preview`
                      : `${PRESET_PACKS.length} packs across ${PRESET_CATEGORIES.length} categories`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPresetsModal(false)}
                aria-label="Close preset library"
                className="btn-secondary w-9 h-9 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Timer for preset bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl bg-surface-2 border border-border px-4 py-3">
              <div className="min-w-0">
                <p className="field-label">Timer for preset</p>
                <p className="text-xs text-muted mt-0.5">
                  {presetTimeSec === 'default'
                    ? 'Uses each pack’s built-in pace'
                    : `Sets all 10 questions to ${presetTimeSec}s`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-[12px] bg-surface border border-border self-start sm:self-center shrink-0">
                <button
                  type="button"
                  onClick={() => setPresetTimeSec('default')}
                  className={`px-2.5 py-1 rounded-[8px] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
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
                    className={`px-2 py-1 rounded-[8px] text-xs font-mono font-medium tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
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

            {/* View 1: 2-column Category Grid */}
            {!selectedCategory && !previewPack && (
              <div className="overflow-y-auto flex-1 min-h-0 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {PRESET_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setPresetCategoryId(cat.id)}
                      className="card card--interactive text-left flex flex-col gap-3 cursor-pointer"
                    >
                      <span className="text-2xl leading-none" aria-hidden="true">
                        {cat.emoji}
                      </span>
                      <div className="space-y-0.5">
                        <p className="font-display font-semibold text-base text-text">
                          {cat.title}
                        </p>
                        <p className="text-sm text-faint tabular-nums">
                          {cat.packIds.length} packs
                        </p>
                      </div>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setPresetCategoryId('all')}
                    className="card card--interactive text-left flex flex-col justify-between gap-3 cursor-pointer"
                  >
                    <span className="field-label">Browse</span>
                    <div className="space-y-0.5">
                      <p className="font-display font-semibold text-base text-text">All packs</p>
                      <p className="text-sm text-faint tabular-nums">
                        {PRESET_PACKS.length} packs total
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* View 2: Divider Pack List */}
            {selectedCategory !== undefined && (presetCategoryId === 'all' || selectedCategory) && !previewPack && (
              <div className="overflow-y-auto flex-1 min-h-0 divide-y divide-border border-t border-b border-border">
                {(presetCategoryId === 'all' ? PRESET_PACKS : categoryPacks).map((pack) => {
                  const canAppend = questions.length + pack.questions.length <= MAX_QUESTIONS;
                  return (
                    <div
                      key={pack.id}
                      className="min-h-[72px] py-3.5 flex items-center justify-between gap-4 min-w-0"
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewPackId(pack.id)}
                        className="flex-1 min-w-0 text-left cursor-pointer group"
                      >
                        <p className="font-display font-medium text-base text-text group-hover:underline underline-offset-4 truncate">
                          {pack.title}
                        </p>
                        <p className="text-sm text-faint tabular-nums truncate mt-0.5">
                          {pack.questions.length} questions · ~{estimateMinutes(pack.questions)} min
                        </p>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        {questions.length > 0 && canAppend && (
                          <button
                            type="button"
                            onClick={() => handleApplyPreset(pack, 'append')}
                            className="btn-secondary px-3 h-9 text-xs cursor-pointer whitespace-nowrap"
                          >
                            Add +10
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleApplyPreset(pack, 'replace')}
                          className="btn-primary px-3.5 h-9 text-xs cursor-pointer whitespace-nowrap"
                        >
                          {questions.length === 0 ? 'Use pack' : 'Replace'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* View 3: Clean Pack Preview (divider rows, number + prompt only) */}
            {previewPack && (
              <>
                <div className="overflow-y-auto flex-1 min-h-0 divide-y divide-border border-t border-b border-border">
                  {previewPack.questions.map((q, idx) => (
                    <div key={idx} className="py-3.5 flex items-baseline gap-3 text-sm">
                      <span className="font-mono text-xs text-faint tabular-nums w-5 shrink-0">
                        {idx + 1}
                      </span>
                      <p className="text-text leading-snug">{q.prompt}</p>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                  {questions.length > 0 &&
                    questions.length + previewPack.questions.length <= MAX_QUESTIONS && (
                      <button
                        type="button"
                        onClick={() => handleApplyPreset(previewPack, 'append')}
                        className="btn-secondary px-4 h-11 text-sm cursor-pointer whitespace-nowrap"
                      >
                        Add +10 to queue
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => handleApplyPreset(previewPack, 'replace')}
                    className="btn-primary px-5 h-11 text-sm cursor-pointer whitespace-nowrap"
                  >
                    {questions.length === 0 ? 'Use this round' : 'Replace queue'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Paste a list modal */}
      {showImportModal && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Paste a list of questions"
        >
          <div className="bg-surface rounded-2xl border border-border w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5 min-w-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display font-semibold text-xl text-text">Paste a list</h2>
                <p className="text-sm text-muted mt-1 break-words">
                  Leave a blank line between questions, and put * on the right answer (or add Answer: A).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                aria-label="Close paste modal"
                className="btn-secondary w-9 h-9 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setImportText(TEXT_FORMAT_SPEC_EXAMPLE);
                  setImportErrors([]);
                }}
                className="btn-secondary px-3.5 h-8 cursor-pointer"
              >
                Load example
              </button>
              <span className="text-muted">
                Supports plain text, A/B/C/D, bullets, *, (correct), or Answer:
              </span>
            </div>

            <textarea
              rows={10}
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                setImportErrors([]);
              }}
              placeholder={`Who left the fridge open?\nSam\n*Ada\nLeo\n\nWhich burner heats evenly?\nA) Front left\nB) Back right\nAnswer: A`}
              className="w-full rounded-[14px] border border-border bg-surface text-text placeholder:text-faint p-4 text-sm leading-relaxed focus:outline-none focus:border-text"
            />

            {importText.trim().length > 0 && importErrors.length === 0 && (() => {
              const preview = parseQuestionsInput(importText);
              if (preview.questions.length > 0 && preview.errors.length === 0) {
                return (
                  <p className="text-xs font-medium text-success tabular-nums">
                    Ready to add · {preview.questions.length}{' '}
                    {preview.questions.length === 1 ? 'question' : 'questions'} detected.
                  </p>
                );
              }
              return null;
            })()}

            {importErrors.length > 0 && (
              <div className="rounded-2xl border border-danger p-4 space-y-1">
                {importErrors.map((err, i) => (
                  <p key={i} className="text-xs font-medium text-danger">
                    {err}
                  </p>
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-1 p-1 rounded-[12px] bg-surface-2 border border-border w-fit">
                <button
                  type="button"
                  onClick={() => setImportMode('append')}
                  className={`px-3.5 py-1.5 rounded-[9px] text-xs font-medium cursor-pointer ${
                    importMode === 'append' ? 'bg-accent text-on-accent' : 'text-muted hover:text-text'
                  }`}
                >
                  Add to queue
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode('replace')}
                  className={`px-3.5 py-1.5 rounded-[9px] text-xs font-medium cursor-pointer ${
                    importMode === 'replace' ? 'bg-accent text-on-accent' : 'text-muted hover:text-text'
                  }`}
                >
                  Replace queue
                </button>
              </div>

              <div className="flex items-center gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="btn-ghost px-4 h-11 text-sm cursor-pointer"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={handleImportSubmit}
                  className="btn-primary px-5 h-11 text-sm cursor-pointer"
                >
                  Add questions
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
