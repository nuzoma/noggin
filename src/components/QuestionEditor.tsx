import { useEffect, useMemo, useRef, useState } from 'react';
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
  lobbyTimerDurationSec: number | null;
  questions: Question[];
  onTitleChange: (nextTitle: string) => void;
  onPlayModeChange: (
    playMode: PlayMode,
    teamAName: string | null,
    teamBName: string | null,
  ) => void;
  onLobbyTimerChange: (durationSec: number | null) => void;
  onChange: (next: QuestionInput[]) => void;
  onOpenLobby: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];
const MIN_QUESTIONS = 10;
const MAX_QUESTIONS = 50;
const LOBBY_TIMER_PRESETS: { label: string; sec: number | null }[] = [
  { label: 'Off', sec: null },
  { label: '1m', sec: 60 },
  { label: '2m', sec: 120 },
  { label: '3m', sec: 180 },
  { label: '5m', sec: 300 },
  { label: '10m', sec: 600 },
];

function shuffleList(items: QuestionInput[]): QuestionInput[] {
  if (items.length < 2) return items.slice();
  const indexed = items.map((q, origIdx) => ({ q, origIdx }));
  for (let i = indexed.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
  }
  if (indexed.every((item, idx) => item.origIdx === idx)) {
    [indexed[0], indexed[1]] = [indexed[1], indexed[0]];
  }
  return indexed.map((item) => item.q);
}

export function QuestionEditor({
  roomCode,
  title,
  playMode,
  teamAName,
  teamBName,
  lobbyTimerDurationSec,
  questions,
  onTitleChange,
  onPlayModeChange,
  onLobbyTimerChange,
  onChange,
  onOpenLobby,
}: QuestionEditorProps) {
  const [roundTitle, setRoundTitle] = useState(title);
  const [localTeamA, setLocalTeamA] = useState(teamAName ?? '');
  const [localTeamB, setLocalTeamB] = useState(teamBName ?? '');

  const [showComposerModal, setShowComposerModal] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingScoring, setEditingScoring] = useState<QuestionScoring>('correct');
  const [prompt, setPrompt] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [correctIndex, setCorrectIndex] = useState<number | null>(null);
  const [timeLimitSec, setTimeLimitSec] = useState(20);
  const [formError, setFormError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [justShuffled, setJustShuffled] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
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
    const t = window.setTimeout(() => setToastMsg(null), 3200);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    if (!justShuffled) return;
    const t = window.setTimeout(() => setJustShuffled(false), 1200);
    return () => window.clearTimeout(t);
  }, [justShuffled]);

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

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

  const focusPrompt = () => {
    requestAnimationFrame(() => {
      promptRef.current?.focus();
    });
  };

  const handleOpenComposer = () => {
    resetForm();
    setShowComposerModal(true);
    focusPrompt();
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
    setShowComposerModal(true);
    focusPrompt();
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
    setShowComposerModal(false);
  };

  const handleDelete = (idx: number) => {
    const current = toInputs(questions);
    current.splice(idx, 1);
    commitQuestions(current);
    if (editingIndex === idx) {
      resetForm();
      setShowComposerModal(false);
    }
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
    commitQuestions(shuffleList(toInputs(questions)));
    setJustShuffled(true);
  };

  const handleClearQueue = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    commitQuestions([]);
    setConfirmClear(false);
    setStartError(null);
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
    setToastMsg(`${result.questions.length} added · ${combined.length} total`);
  };

  const handleMergeFromLibrary = (
    incoming: QuestionInput[],
    meta: { packTitles: string[]; shuffleAfter: boolean },
  ) => {
    const current = toInputs(questions);
    const merged = [...current, ...incoming];
    if (merged.length > MAX_QUESTIONS) return;

    const finalList = meta.shuffleAfter ? shuffleList(merged) : merged;

    let nextTitle = roundTitle;
    const normalizedTitle = roundTitle.trim().toLowerCase();
    const isUntitled =
      !normalizedTitle ||
      normalizedTitle === 'untitled round' ||
      normalizedTitle === 'untitled house round';

    if (current.length === 0 && isUntitled) {
      nextTitle = meta.packTitles.length === 1 ? meta.packTitles[0] : 'Mixed Round';
      setRoundTitle(nextTitle);
      onTitleChange(nextTitle);
    }

    commitQuestions(finalList, nextTitle);
    resetForm();
    setStartError(null);
    setConfirmClear(false);
    if (meta.shuffleAfter) setJustShuffled(true);
    setToastMsg(
      meta.shuffleAfter
        ? `${incoming.length} added & shuffled · ${finalList.length} total`
        : `${incoming.length} added · ${finalList.length} total`,
    );
  };

  const handleApplyAllTimers = (sec: number) => {
    if (questions.length === 0) return;
    commitQuestions(
      toInputs(questions).map((q) => ({
        ...q,
        timeLimitSec: sec,
      })),
    );
  };

  const existingPrompts = useMemo(() => questions.map((q) => q.prompt), [questions]);

  const estimatedMinutes = useMemo(() => {
    if (questions.length === 0) return 0;
    const totalSec = questions.reduce((sum, q) => sum + (q.timeLimitSec || 20) + 5, 0);
    return Math.max(1, Math.round(totalSec / 60));
  }, [questions]);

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
        teamsIdentical ? 'Give the teams different names.' : 'Name both teams first.',
      );
      return;
    }
    if (questions.length < MIN_QUESTIONS) {
      setStartError(
        `Add at least ${MIN_QUESTIONS - questions.length} more to start (${questions.length}/${MIN_QUESTIONS}).`,
      );
      return;
    }
    setStartError(null);
    onOpenLobby();
  };

  const canStart = questions.length >= MIN_QUESTIONS && !teamsIncomplete;
  const startButtonLabel = teamsIncomplete
    ? 'Name both teams'
    : questions.length < MIN_QUESTIONS
      ? `Start (${questions.length}/${MIN_QUESTIONS})`
      : 'Start round';

  const firstTimer = questions[0]?.timeLimitSec;
  const allSameTimer =
    firstTimer !== undefined && questions.every((q) => q.timeLimitSec === firstTimer);

  return (
    <div className="max-w-3xl mx-auto px-5 sm:px-6 py-6 sm:py-8 space-y-6 min-w-0">
      {/* Top Row: Round Title + Single Dominant Start CTA */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 min-w-0">
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-2.5 text-xs">
            <label htmlFor="round-title" className="field-label">
              Round title
            </label>
            <span className="text-faint" aria-hidden="true">
              ·
            </span>
            <span
              className={`font-mono tabular-nums ${
                questions.length >= MIN_QUESTIONS ? 'text-accent font-medium' : 'text-faint'
              }`}
            >
              {questions.length}/{MAX_QUESTIONS}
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
            className="w-full min-w-0 bg-transparent border-b border-border focus:border-accent pb-1.5 font-display font-semibold text-2xl sm:text-[28px] text-text placeholder:text-faint focus:outline-none transition-colors"
          />
          {startError && (
            <p className="text-sm font-medium text-danger pt-1" role="alert">
              {startError}
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={teamsIncomplete}
          onClick={handleTryOpenLobby}
          className={`btn-primary inline-flex items-center justify-center gap-2 px-5 h-11 text-sm whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
            !canStart && !teamsIncomplete ? 'opacity-60' : ''
          }`}
        >
          {startButtonLabel}
          <ArrowRight className="w-4 h-4 shrink-0" />
        </button>
      </div>

      {/* Compact Single-Strip Settings (Mode + Lobby Timer) */}
      <div className="py-3.5 border-y border-border space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 min-w-0">
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <span className="field-label shrink-0">Mode</span>
            <div className="inline-flex items-center p-1 rounded-[11px] bg-surface-2">
              <button
                type="button"
                onClick={() => {
                  setLocalTeamA('');
                  setLocalTeamB('');
                  onPlayModeChange('individual', null, null);
                  setStartError(null);
                }}
                className={`px-3 py-1 rounded-[8px] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  playMode === 'individual'
                    ? 'bg-surface text-text'
                    : 'text-muted hover:text-text'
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
                className={`px-3 py-1 rounded-[8px] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  playMode === 'team' ? 'bg-surface text-text' : 'text-muted hover:text-text'
                }`}
              >
                Team
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 min-w-0">
            <span className="field-label shrink-0">Lobby timer</span>
            <div className="w-full sm:w-auto grid grid-cols-6 sm:inline-flex items-center gap-1 p-1 rounded-[11px] bg-surface-2 min-w-0">
              {LOBBY_TIMER_PRESETS.map((opt) => {
                const active = lobbyTimerDurationSec === opt.sec;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => onLobbyTimerChange(opt.sec)}
                    className={`px-2 py-1.5 sm:py-1 rounded-[8px] text-xs font-mono font-medium text-center tabular-nums transition-colors cursor-pointer whitespace-nowrap min-w-0 ${
                      active ? 'bg-accent text-on-accent' : 'text-muted hover:text-text'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {playMode === 'team' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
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
              placeholder="Team 1 name"
              aria-label="Team 1 name"
              className="w-full h-10 rounded-[12px] border border-border focus:border-accent focus:outline-none bg-surface px-3.5 text-sm font-medium text-text placeholder:text-faint"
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
              placeholder="Team 2 name"
              aria-label="Team 2 name"
              className="w-full h-10 rounded-[12px] border border-border focus:border-accent focus:outline-none bg-surface px-3.5 text-sm font-medium text-text placeholder:text-faint"
            />
            {teamsIdentical && (
              <p className="sm:col-span-2 text-xs font-medium text-danger" role="alert">
                Give the teams different names.
              </p>
            )}
          </div>
        )}
      </div>

      {toastMsg && (
        <div
          role="status"
          className="rounded-xl bg-accent-soft px-4 py-2.5 flex items-center justify-between gap-3 text-sm"
        >
          <span className="font-medium text-accent tabular-nums">{toastMsg}</span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            aria-label="Dismiss message"
            className="text-accent/70 hover:text-accent cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Question Queue */}
      {questions.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface px-6 py-14 text-center space-y-5">
          <div className="space-y-1.5">
            <h2 className="font-display font-semibold text-xl text-text">Build your round</h2>
            <p className="text-sm text-muted max-w-sm mx-auto leading-relaxed">
              Mix packs from the {LIVE_PACK_COUNT} in the library, shuffle them together, or add your
              own.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowLibraryModal(true)}
              className="btn-primary px-6 h-11 text-sm cursor-pointer whitespace-nowrap"
            >
              Pick from library
            </button>
            <button
              type="button"
              onClick={handleOpenComposer}
              className="btn-secondary px-4 h-11 text-sm cursor-pointer whitespace-nowrap"
            >
              Write
            </button>
            <button
              type="button"
              onClick={() => {
                setImportErrors([]);
                setShowImportModal(true);
              }}
              className="btn-ghost px-3.5 h-11 text-sm cursor-pointer whitespace-nowrap"
            >
              Paste list
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Focused Queue Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-0.5">
            <p className="text-xs text-muted tabular-nums">
              <span className="font-medium text-text">
                {questions.length} {questions.length === 1 ? 'question' : 'questions'}
              </span>{' '}
              · ~{estimatedMinutes} min
            </p>

            <div className="flex flex-wrap items-center gap-1.5">
              {questions.length < MAX_QUESTIONS && (
                <button
                  type="button"
                  onClick={() => setShowLibraryModal(true)}
                  className="btn-secondary inline-flex items-center gap-1.5 px-3 h-9 text-xs cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add packs
                </button>
              )}

              {questions.length >= 2 && (
                <button
                  type="button"
                  onClick={handleShuffleQuestions}
                  className={`inline-flex items-center gap-1.5 px-3 h-9 rounded-[14px] text-xs font-medium cursor-pointer whitespace-nowrap transition-colors border ${
                    justShuffled
                      ? 'bg-accent-soft border-accent text-accent'
                      : 'btn-secondary'
                  }`}
                >
                  {justShuffled ? (
                    <>
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      Shuffled
                    </>
                  ) : (
                    <>
                      <Shuffle className="w-3.5 h-3.5" />
                      Shuffle
                    </>
                  )}
                </button>
              )}

              <select
                aria-label="Set timer for all questions"
                value={allSameTimer ? String(firstTimer) : ''}
                onChange={(e) => {
                  const sec = Number(e.target.value);
                  if (sec) handleApplyAllTimers(sec);
                }}
                className="h-9 rounded-[14px] border border-border bg-surface px-2.5 text-xs font-mono font-medium text-text tabular-nums cursor-pointer focus:outline-none focus:border-accent"
              >
                {!allSameTimer && <option value="">Mixed pace</option>}
                {[5, 10, 15, 20, 30].map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}s each
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleClearQueue}
                className={`px-2.5 h-9 rounded-[12px] text-xs font-medium cursor-pointer whitespace-nowrap transition-colors ${
                  confirmClear
                    ? 'bg-danger-soft text-danger'
                    : 'btn-ghost hover:text-danger'
                }`}
              >
                {confirmClear ? 'Clear all?' : 'Clear'}
              </button>
            </div>
          </div>

          <div className="bg-surface rounded-2xl border border-border overflow-hidden divide-y divide-border">
            {questions.map((q, idx) => {
              const badgeClass = `opt-badge-${q.correctIndex % 4}`;
              return (
                <div
                  key={q.id}
                  className="group px-4 sm:px-5 py-3 flex items-start justify-between gap-3 min-w-0 hover:bg-surface-2/40 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-baseline gap-2.5 min-w-0">
                      <span className="font-mono text-xs text-faint tabular-nums w-5 shrink-0">
                        {idx + 1}.
                      </span>
                      <p className="font-display font-medium text-sm text-text leading-snug break-words">
                        {q.prompt}
                      </p>
                    </div>
                    <div className="pl-[30px] flex items-center gap-2 text-xs text-muted min-w-0">
                      <span className="font-mono tabular-nums text-faint shrink-0">
                        {q.timeLimitSec}s
                      </span>
                      {q.scoring === 'majority' ? (
                        <span className="truncate">· Majority rules</span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                          <span
                            className={`inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-bold shrink-0 ${badgeClass}`}
                          >
                            {OPTION_LETTERS[q.correctIndex]}
                          </span>
                          <span className="truncate">{q.options[q.correctIndex]}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0 sm:opacity-50 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => handleMove(idx, -1)}
                      disabled={idx === 0}
                      aria-label="Move question up"
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-text disabled:opacity-20 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMove(idx, 1)}
                      disabled={idx === questions.length - 1}
                      aria-label="Move question down"
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-text disabled:opacity-20 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEditClick(idx)}
                      aria-label="Edit question"
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-muted hover:text-accent cursor-pointer"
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

          {questions.length < MAX_QUESTIONS && (
            <div className="flex flex-wrap items-center gap-4 px-1 pt-1 text-sm">
              <button
                type="button"
                onClick={handleOpenComposer}
                className="btn-ghost inline-flex items-center gap-1.5 px-1 py-1 text-sm cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Write a question
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportErrors([]);
                  setShowImportModal(true);
                }}
                className="btn-ghost px-1 py-1 text-sm cursor-pointer whitespace-nowrap"
              >
                Paste a list
              </button>
            </div>
          )}
        </div>
      )}

      {/* Focused Add / Edit Question Modal */}
      {showComposerModal && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingIndex !== null ? 'Edit question' : 'Add question'}
        >
          <form
            onSubmit={handleSaveQuestion}
            className="bg-surface rounded-2xl border border-border w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-5 min-w-0"
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display font-semibold text-xl text-text">
                {editingIndex !== null ? `Edit question #${editingIndex + 1}` : 'Add question'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setShowComposerModal(false);
                }}
                aria-label="Close question editor"
                className="btn-secondary w-9 h-9 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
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
                className="w-full rounded-[14px] border border-border focus:border-accent focus:outline-none px-4 py-3 text-base bg-bg text-text placeholder:text-faint resize-none"
              />
            </div>

            <div className="space-y-2.5 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="field-label">
                  {editingScoring === 'majority'
                    ? 'Options — majority rules'
                    : 'Options — tap letter for right answer'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setEditingScoring((prev) => (prev === 'correct' ? 'majority' : 'correct'))
                  }
                  className="text-xs font-medium text-accent hover:underline underline-offset-4 cursor-pointer"
                >
                  {editingScoring === 'majority' ? 'Switch to right answer' : 'Use majority vote'}
                </button>
              </div>

              <div className="space-y-2 min-w-0">
                {options.map((val, idx) => {
                  const isCorrect = editingScoring !== 'majority' && correctIndex === idx;
                  const badgeClass = `opt-badge-${idx % 4}`;
                  return (
                    <div key={idx} className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        disabled={editingScoring === 'majority'}
                        onClick={() => setCorrectIndex(idx)}
                        aria-label={`Mark option ${OPTION_LETTERS[idx]} as correct`}
                        className={`w-9 h-9 rounded-full flex items-center justify-center font-display font-bold text-xs shrink-0 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default ${
                          isCorrect
                            ? 'bg-success text-on-accent'
                            : `${badgeClass} hover:opacity-85`
                        }`}
                      >
                        {isCorrect ? <Check className="w-4 h-4 stroke-[2.5]" /> : OPTION_LETTERS[idx]}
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
                        className="flex-1 min-w-0 w-full h-11 rounded-[12px] border border-border focus:border-accent focus:outline-none px-3.5 text-sm bg-bg text-text placeholder:text-faint"
                      />
                    </div>
                  );
                })}
              </div>

              {options.length < 4 && (
                <button
                  type="button"
                  onClick={handleAddOptionField}
                  className="btn-ghost inline-flex items-center gap-1.5 text-xs px-1.5 py-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add option
                </button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-border min-w-0">
              <div className="w-full sm:w-auto grid grid-cols-5 sm:inline-flex items-center gap-1 p-1 rounded-[12px] bg-surface-2 min-w-0">
                {[5, 10, 15, 20, 30].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setTimeLimitSec(sec)}
                    className={`px-2.5 py-1.5 sm:py-1 rounded-[8px] text-xs font-mono font-semibold text-center tabular-nums transition-colors cursor-pointer min-w-0 ${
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
                className="btn-primary w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-5 h-11 text-sm cursor-pointer whitespace-nowrap shrink-0"
              >
                {editingIndex !== null ? 'Save edit' : 'Add question'}
              </button>
            </div>

            {formError && (
              <p className="text-sm font-medium text-danger" role="alert">
                {formError}
              </p>
            )}
          </form>
        </div>
      )}

      {/* The Library Modal */}
      {showLibraryModal && (
        <LibraryModal
          currentQuestionCount={questions.length}
          maxQuestions={MAX_QUESTIONS}
          existingPrompts={existingPrompts}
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
                  Paste pipe-separated lines (Question | A | B | C | D | A) or plain text with * on
                  the right answer.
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
                Supports pipe (|), CSV, JSON, A/B/C/D, *, (correct), or Answer:
              </span>
            </div>

            <textarea
              rows={10}
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                setImportErrors([]);
              }}
              placeholder={`What's the capital of Nigeria? | Lagos | Abuja | Kano | Ibadan | B\n\nOr leave a blank line between plain-text questions:\nWho left the fridge open?\nSam\n*Ada\nLeo`}
              className="w-full rounded-[14px] border border-border bg-bg text-text placeholder:text-faint p-4 text-sm leading-relaxed focus:outline-none focus:border-accent"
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
              <div className="flex items-center gap-1 p-1 rounded-[12px] bg-surface-2 w-fit">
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
