import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  Pencil,
  Plus,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { LIVE_PACK_COUNT } from '../shared/library';
import { TEXT_FORMAT_SPEC_EXAMPLE, parseQuestionsInput } from '../shared/presets';
import type { PlayMode, Question, QuestionInput, QuestionScoring } from '../shared/types';
import { LibraryModal } from './LibraryModal';

interface QuestionEditorProps {
  roomCode: string;
  title: string;
  playMode: PlayMode;
  teamAName: string | null;
  teamBName: string | null;
  questions: Question[];
  onTitleChange: (nextTitle: string) => void;
  onPlayModeChange: (
    playMode: PlayMode,
    teamAName: string | null,
    teamBName: string | null,
  ) => void;
  onChange: (next: QuestionInput[]) => void;
  onOpenLobby: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const MIN_QUESTIONS = 10;
const MAX_QUESTIONS = 50;

export function QuestionEditor({
  roomCode,
  title,
  playMode,
  teamAName,
  teamBName,
  questions,
  onTitleChange,
  onPlayModeChange,
  onChange,
  onOpenLobby,
}: QuestionEditorProps) {
  const [roundTitle, setRoundTitle] = useState(title);
  const [localTeamA, setLocalTeamA] = useState(teamAName ?? '');
  const [localTeamB, setLocalTeamB] = useState(teamBName ?? '');

  const [showComposer, setShowComposer] = useState(() => questions.length === 0);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingScoring, setEditingScoring] = useState<QuestionScoring>('correct');
  const [prompt, setPrompt] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [correctIndex, setCorrectIndex] = useState<number | null>(null);
  const [timeLimitSec, setTimeLimitSec] = useState(20);
  const [formError, setFormError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const composerRef = useRef<HTMLFormElement | null>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setRoundTitle(title);
  }, [title]);

  useEffect(() => {
    setLocalTeamA(teamAName ?? '');
  }, [teamAName]);

  useEffect(() => {
    setLocalTeamB(teamBName ?? '');
  }, [teamBName]);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 4000);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  const toInputs = (list: Question[]): QuestionInput[] =>
    list.map((q) => ({
      prompt: q.prompt,
      options: q.options,
      correctIndex: q.correctIndex,
      timeLimitSec: q.timeLimitSec,
      scoring: q.scoring ?? 'correct',
    }));

  const saveDraftToStorage = (nextQuestions: QuestionInput[], nextTitle: string) => {
    try {
      localStorage.setItem(
        `noggin_draft_${roomCode}`,
        JSON.stringify({ title: nextTitle, questions: nextQuestions, updatedAt: Date.now() }),
      );
    } catch {
      // Ignore quota errors
    }
  };

  const commitQuestions = (next: QuestionInput[], titleOverride?: string) => {
    saveDraftToStorage(next, titleOverride ?? roundTitle);
    onChange(next);
  };

  const resetForm = () => {
    setEditingIndex(null);
    setEditingScoring('correct');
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
    setEditingScoring(q.scoring ?? 'correct');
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
    if (editingScoring !== 'majority' && mappedCorrect === -1) {
      setFormError('This question needs a correct answer picked before you can save it.');
      return;
    }

    const newItem: QuestionInput = {
      prompt: cleanPrompt,
      options: kept.map((k) => k.text),
      correctIndex: mappedCorrect >= 0 ? mappedCorrect : 0,
      timeLimitSec,
      scoring: editingScoring,
    };

    const current = toInputs(questions);
    if (editingIndex !== null && current[editingIndex]) {
      current[editingIndex] = newItem;
    } else {
      current.push(newItem);
    }

    commitQuestions(current);
    resetForm();
  };

  const handleDelete = (idx: number) => {
    const current = toInputs(questions);
    current.splice(idx, 1);
    commitQuestions(current);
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
    commitQuestions(current);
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
    commitQuestions(indexed.map((item) => item.q));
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

    commitQuestions(combined);
    setImportText('');
    setImportErrors([]);
    setStartError(null);
    setShowImportModal(false);
    setShowComposer(false);
    setToastMsg(`${result.questions.length} questions added. ${combined.length} total.`);
  };

  const handleMergeFromLibrary = (incoming: QuestionInput[], packTitle: string) => {
    const current = toInputs(questions);
    const combined = [...current, ...incoming];
    if (combined.length > MAX_QUESTIONS) return;

    let nextTitle = roundTitle;
    if (
      current.length === 0 &&
      (!roundTitle.trim() ||
        roundTitle.trim().toLowerCase() === 'untitled round' ||
        roundTitle.trim().toLowerCase() === 'untitled house round')
    ) {
      nextTitle = packTitle;
      setRoundTitle(packTitle);
      onTitleChange(packTitle);
    }

    commitQuestions(combined, nextTitle);
    resetForm();
    setShowComposer(false);
    setStartError(null);
    setToastMsg(`${incoming.length} questions added. ${combined.length} total.`);
  };

  const handleApplyAllTimers = (sec: number) => {
    if (questions.length === 0) return;
    commitQuestions(
      toInputs(questions).map((q) => ({
        ...q,
        timeLimitSec: sec,
      })),
    );
    if (editingIndex !== null) {
      setTimeLimitSec(sec);
    }
  };

  const cleanTeamA = localTeamA.trim();
  const cleanTeamB = localTeamB.trim();
  const teamsIdentical =
    playMode === 'team' &&
    cleanTeamA.length > 0 &&
    cleanTeamB.length > 0 &&
    cleanTeamA.toLowerCase() === cleanTeamB.toLowerCase();
  const teamsIncomplete =
    playMode === 'team' && (cleanTeamA.length === 0 || cleanTeamB.length === 0 || teamsIdentical);

  const handleTryOpenLobby = () => {
    if (teamsIncomplete) {
      setStartError(
        teamsIdentical
          ? 'Give the teams different names.'
          : 'Start round (name both teams first)',
      );
      return;
    }
    if (questions.length < MIN_QUESTIONS) {
      setStartError(
        `You need at least ${MIN_QUESTIONS} questions to start (currently ${questions.length}).`,
      );
      return;
    }
    setStartError(null);
    onOpenLobby();
  };

  const canStart = questions.length >= MIN_QUESTIONS && !teamsIncomplete;
  const startButtonLabel = teamsIncomplete
    ? 'Start round (name both teams first)'
    : questions.length < MIN_QUESTIONS
      ? 'Start round (needs 10+)'
      : 'Start round';

  const countStatus =
    questions.length < MIN_QUESTIONS
      ? `${questions.length} of ${MIN_QUESTIONS} min`
      : `${questions.length} of ${MAX_QUESTIONS} · Ready`;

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
            onClick={() => setShowLibraryModal(true)}
            className="btn-secondary px-5 h-[52px] text-sm whitespace-nowrap shrink-0 cursor-pointer"
          >
            📚 Browse the library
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
            disabled={teamsIncomplete}
            onClick={handleTryOpenLobby}
            className={`btn-primary inline-flex items-center gap-2 px-6 h-[52px] text-base whitespace-nowrap shrink-0 cursor-pointer ${
              !canStart && !teamsIncomplete ? 'opacity-60' : ''
            }`}
          >
            {startButtonLabel}
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>
      </div>

      {toastMsg && (
        <div
          role="status"
          className="rounded-2xl border border-border bg-surface px-5 py-3.5 flex items-center justify-between gap-3 text-sm"
        >
          <span className="font-medium text-text tabular-nums">{toastMsg}</span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            aria-label="Dismiss message"
            className="text-faint hover:text-text cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* How are we playing? (Individual / Team setup section) */}
      <section className="card space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="font-display font-semibold text-base text-text">How are we playing?</h2>
            <p className="text-xs text-muted">
              {playMode === 'team'
                ? 'Players pick a team when joining. Winner is decided by average score per player.'
                : 'Everyone plays for themselves on the leaderboard.'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:w-64 shrink-0">
            <button
              type="button"
              onClick={() => {
                setLocalTeamA('');
                setLocalTeamB('');
                onPlayModeChange('individual', null, null);
                setStartError(null);
              }}
              className={`h-11 rounded-[12px] text-sm font-medium border transition-colors cursor-pointer ${
                playMode === 'individual'
                  ? 'bg-accent border-accent text-on-accent'
                  : 'bg-surface border-border text-text hover:border-text-faint'
              }`}
            >
              Individual
            </button>
            <button
              type="button"
              onClick={() => {
                onPlayModeChange('team', cleanTeamA || null, cleanTeamB || null);
                setStartError(null);
              }}
              className={`h-11 rounded-[12px] text-sm font-medium border transition-colors cursor-pointer ${
                playMode === 'team'
                  ? 'bg-accent border-accent text-on-accent'
                  : 'bg-surface border-border text-text hover:border-text-faint'
              }`}
            >
              Team
            </button>
          </div>
        </div>

        {playMode === 'team' && (
          <div className="pt-3 border-t border-border space-y-3">
            <span className="field-label block">Team names</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                maxLength={16}
                value={localTeamA}
                onChange={(e) => {
                  const val = e.target.value;
                  setLocalTeamA(val);
                  onPlayModeChange('team', val.trim() || null, cleanTeamB || null);
                  setStartError(null);
                }}
                placeholder="Team 1"
                aria-label="Team 1 name"
                className="w-full h-11 rounded-[12px] border border-border focus:border-text focus:outline-none bg-bg px-3.5 text-sm font-medium text-text placeholder:text-faint"
              />
              <input
                type="text"
                maxLength={16}
                value={localTeamB}
                onChange={(e) => {
                  const val = e.target.value;
                  setLocalTeamB(val);
                  onPlayModeChange('team', cleanTeamA || null, val.trim() || null);
                  setStartError(null);
                }}
                placeholder="Team 2"
                aria-label="Team 2 name"
                className="w-full h-11 rounded-[12px] border border-border focus:border-text focus:outline-none bg-bg px-3.5 text-sm font-medium text-text placeholder:text-faint"
              />
            </div>
            {teamsIdentical && (
              <p className="text-sm font-medium text-danger" role="alert">
                Give the teams different names.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Main Setup Workspace */}
      <div
        className={
          showComposer ? 'grid grid-cols-1 lg:grid-cols-12 gap-8 items-start' : 'space-y-4'
        }
      >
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
              <span className="field-label block">
                {editingScoring === 'majority'
                  ? 'Options — majority vote decides the winner'
                  : 'Options — tap letter for correct'}
              </span>
              <div className="space-y-2.5 min-w-0">
                {options.map((val, idx) => {
                  const isCorrect = editingScoring !== 'majority' && correctIndex === idx;
                  return (
                    <div key={idx} className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        disabled={editingScoring === 'majority'}
                        onClick={() => setCorrectIndex(idx)}
                        aria-label={`Mark option ${OPTION_LETTERS[idx]} as correct`}
                        className={`w-9 h-9 rounded-full border flex items-center justify-center font-display font-semibold text-xs shrink-0 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default ${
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

            {questions.length > 0 &&
              (() => {
                const firstTimer = questions[0]?.timeLimitSec;
                const allSameTimer =
                  firstTimer !== undefined &&
                  questions.every((q) => q.timeLimitSec === firstTimer);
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
              <p className="text-sm text-muted max-w-md mx-auto">
                Add questions on the left, paste a list, or browse the library ({LIVE_PACK_COUNT}{' '}
                packs live. More on the way.).
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setShowLibraryModal(true)}
                  className="btn-secondary px-4 h-10 text-sm cursor-pointer"
                >
                  📚 Browse the library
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
                        {q.scoring === 'majority' ? (
                          <span>Majority rules</span>
                        ) : (
                          <span>
                            {OPTION_LETTERS[q.correctIndex]}. {q.options[q.correctIndex]}
                          </span>
                        )}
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

      {/* The Library Modal (4-flow: Category grid -> Pack list -> Pack preview -> Pick questions) */}
      {showLibraryModal && (
        <LibraryModal
          currentQuestionCount={questions.length}
          maxQuestions={MAX_QUESTIONS}
          onMergeQuestions={handleMergeFromLibrary}
          onClose={() => setShowLibraryModal(false)}
        />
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
                  Leave a blank line between questions, and put * on the right answer (or add
                  Answer: A).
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

            {importText.trim().length > 0 &&
              importErrors.length === 0 &&
              (() => {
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
