import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { loadActiveAttempt, saveActiveAttempt } from '../lib/storage.js';
import {
  DEFAULT_EXAM_CONFIG,
  normalizeExamConfig,
  getExamSections,
  getDefaultDurationMinutes,
  getSectionLabel,
  questionBelongsToSection,
  formatMarks,
  hasNegativeMarking,
} from '../lib/examConfig.js';
import Icon from './Icons.jsx';
import { BrandMark, EmptyState, PageHeader, ProgressBar } from './ui.jsx';

const OPTION_KEYS = ['A', 'B', 'C', 'D'];
const OPTION_LABELS = { A: 'A', B: 'B', C: 'C', D: 'D' };

function formatTime(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

function formatClockTime(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export default function MockTestPage({
  questions,
  passages,
  examConfig = DEFAULT_EXAM_CONFIG,
  initialRetakeQuestions,
  onClearRetake,
  onFinishTest,
  onGoToUpload,
  onGoToSetup,
  onExamActiveChange,
}) {
  const cfg = useMemo(() => normalizeExamConfig(examConfig), [examConfig]);
  const [restoredAttempt, setRestoredAttempt] = useState(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const attempt = await loadActiveAttempt();
      if (mounted) setRestoredAttempt(attempt);
    })();
    return () => { mounted = false; };
  }, []);
  // Setup state
  const topics = useMemo(() => {
    const set = new Set();
    for (const q of questions) {
      set.add(q.topic || 'General');
    }
    return Array.from(set).sort();
  }, [questions]);

  const [selectedTopic, setSelectedTopic] = useState('ALL');
  const filteredPool = useMemo(() => {
    if (selectedTopic === 'ALL') return questions;
    return questions.filter((q) => (q.topic || 'General') === selectedTopic);
  }, [questions, selectedTopic]);

  const [countMode, setCountMode] = useState('all'); // 'all' | 'custom'
  const [customCount, setCustomCount] = useState(
    Math.min(10, Math.max(1, questions.length))
  );
  const [durationMinutes, setDurationMinutes] = useState(() =>
    getDefaultDurationMinutes(cfg, Math.max(1, questions.length))
  );
  const [durationTouched, setDurationTouched] = useState(false);

  // Active exam state
  const [started, setStarted] = useState(() => !!restoredAttempt?.examQuestions?.length);
  const [paused, setPaused] = useState(() => !!restoredAttempt?.paused);
  const [examQuestions, setExamQuestions] = useState(() => restoredAttempt?.examQuestions || []);
  const [currentIndex, setCurrentIndex] = useState(() => restoredAttempt?.currentIndex || 0);
  const [answers, setAnswers] = useState(() => restoredAttempt?.answers || {});
  const [marked, setMarked] = useState(() => restoredAttempt?.marked || {});
  const [visited, setVisited] = useState(() => restoredAttempt?.visited || {});
  const [timeLeft, setTimeLeft] = useState(() => restoredAttempt?.timeLeft || 0);
  const [totalDurationSec, setTotalDurationSec] = useState(() => restoredAttempt?.totalDurationSec || 0);
  const [lastSavedAt, setLastSavedAt] = useState(() => restoredAttempt?.savedAt ? new Date(restoredAttempt.savedAt) : new Date());
  const [activeSectionTopic, setActiveSectionTopic] = useState(() => restoredAttempt?.activeSectionTopic || 'ALL');
  const [violations, setViolations] = useState(0);
  const [violationMsg, setViolationMsg] = useState('');
  const [paletteFilter, setPaletteFilter] = useState('all');
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Initialize exam state from restored attempt once async load completes
  useEffect(() => {
    if (!restoredAttempt) return;
    let mounted = true;
    if (mounted) {
      setStarted(!!restoredAttempt?.examQuestions?.length);
      setPaused(!!restoredAttempt?.paused);
      setExamQuestions(restoredAttempt?.examQuestions || []);
      setCurrentIndex(restoredAttempt?.currentIndex || 0);
      setAnswers(restoredAttempt?.answers || {});
      setMarked(restoredAttempt?.marked || {});
      setVisited(restoredAttempt?.visited || {});
      setTimeLeft(restoredAttempt?.timeLeft || 0);
      setTotalDurationSec(restoredAttempt?.totalDurationSec || 0);
      setLastSavedAt(restoredAttempt?.savedAt ? new Date(restoredAttempt.savedAt) : new Date());
      setActiveSectionTopic(restoredAttempt?.activeSectionTopic || 'ALL');
    }
  }, [restoredAttempt]);

  const submittedRef = useRef(false);
  const latestStateRef = useRef({});
  latestStateRef.current = { examQuestions, answers, timeLeft, totalDurationSec };

  // Notify parent App when exam header takes over
  useEffect(() => {
    if (onExamActiveChange) onExamActiveChange(started);
    return () => {
      if (onExamActiveChange) onExamActiveChange(false);
    };
  }, [started, onExamActiveChange]);

  // Scale the exam's default duration to the selected question count unless manually changed
  useEffect(() => {
    if (durationTouched) return;
    const effectiveCount =
      countMode === 'all'
        ? filteredPool.length
        : Math.min(Math.max(1, Number(customCount) || 1), filteredPool.length);
    setDurationMinutes(getDefaultDurationMinutes(cfg, Math.max(1, effectiveCount)));
  }, [filteredPool.length, countMode, customCount, durationTouched, cfg]);

  useEffect(() => {
    if (!started || examQuestions.length === 0) return;
    saveActiveAttempt({
      examQuestions,
      currentIndex,
      answers,
      marked,
      visited,
      timeLeft,
      totalDurationSec,
      paused,
      activeSectionTopic,
      savedAt: new Date().toISOString(),
    });
    setLastSavedAt(new Date());
  }, [started, examQuestions, currentIndex, answers, marked, visited, timeLeft, totalDurationSec, paused, activeSectionTopic]);

  const enterFullscreen = useCallback(async () => {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen) await el.requestFullscreen();
      else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    } catch {
      // Fullscreen may be blocked by browser; exam still runs.
    }
  }, []);

  const exitFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
    } catch {
      // ignore
    }
  }, []);

  const beginExam = useCallback((selectedQuestions, minutes) => {
    const durationSec = Math.max(60, Math.round(minutes * 60));
    submittedRef.current = false;
    setExamQuestions(selectedQuestions);
    setCurrentIndex(0);
    setAnswers({});
    setMarked({});
    setVisited(selectedQuestions[0] ? { [selectedQuestions[0].id]: true } : {});
    setTimeLeft(durationSec);
    setTotalDurationSec(durationSec);
    setPaused(false);
    setActiveSectionTopic('ALL');
    setLastSavedAt(new Date());
    setViolations(0);
    setViolationMsg('');
    setStarted(true);
    enterFullscreen();
  }, [enterFullscreen]);

  // Mark current question as visited whenever index changes
  useEffect(() => {
    if (!started || !examQuestions[currentIndex]) return;
    const qId = examQuestions[currentIndex].id;
    setVisited((prev) => (prev[qId] ? prev : { ...prev, [qId]: true }));
  }, [started, currentIndex, examQuestions]);

  // Handle retake triggered from Result page
  useEffect(() => {
    if (initialRetakeQuestions && initialRetakeQuestions.length > 0) {
      beginExam(
        initialRetakeQuestions,
        getDefaultDurationMinutes(cfg, initialRetakeQuestions.length)
      );
      onClearRetake();
    }
  }, [initialRetakeQuestions, beginExam, onClearRetake, cfg]);

  const submitExam = useCallback(
    (isAutoSubmit = false) => {
      if (submittedRef.current) return;
      if (!isAutoSubmit) {
        const confirmed = window.confirm(
          'Are you sure you want to submit the mock test?'
        );
        if (!confirmed) return;
      }
      submittedRef.current = true;

      const {
        examQuestions: qs,
        answers: ans,
        timeLeft: remaining,
        totalDurationSec: totalSec,
      } = latestStateRef.current;

      const timeTakenSeconds = Math.max(0, totalSec - remaining);
      saveActiveAttempt(null);
      try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen(); } catch {}
      onFinishTest({
        questions: qs,
        answers: ans,
        timeTakenSeconds,
        submittedAt: new Date().toISOString(),
        examConfig: cfg,
      });
    },
    [onFinishTest, cfg]
  );
  // Strict exam mode: fullscreen + no copy/paste/context menu/selection shortcuts
  useEffect(() => {
    if (!started) return;
    const onFs = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    onFs();

    const block = (e) => { e.preventDefault(); };
    const blockKeys = (e) => {
      const key = (e.key || '').toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && ['c', 'v', 'x', 'a', 's', 'p', 'u'].includes(key)) { e.preventDefault(); return; }
      if (key === 'f12' || (ctrl && e.shiftKey && ['i', 'j', 'c'].includes(key))) { e.preventDefault(); return; }
      if (key === 'printscreen') { e.preventDefault(); }
    };
    document.addEventListener('copy', block);
    document.addEventListener('cut', block);
    document.addEventListener('paste', block);
    document.addEventListener('contextmenu', block);
    document.addEventListener('keydown', blockKeys, true);

    const registerViolation = (reason) => {
      setViolations((v) => {
        const next = v + 1;
        setViolationMsg(`${reason} (violation ${next}/3)`);
        if (next >= 3) {
          setTimeout(() => {
            setViolationMsg('Too many violations. Submitting test...');
            submitExam(true);
          }, 300);
        }
        return next;
      });
    };
    const onVisibility = () => {
      if (document.hidden) registerViolation('Tab/window switch detected.');
    };
    const onBlur = () => {
      if (!document.hidden) registerViolation('Window focus lost.');
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);

    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('copy', block);
      document.removeEventListener('cut', block);
      document.removeEventListener('paste', block);
      document.removeEventListener('contextmenu', block);
      document.removeEventListener('keydown', blockKeys, true);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
    };
  }, [started, submitExam]);


  // Countdown timer (respects Pause)
  useEffect(() => {
    if (!started || paused) return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setTimeout(() => submitExam(true), 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [started, paused, submitExam]);

  // Keyboard shortcuts in active exam (declared before conditional early returns)
  useEffect(() => {
    if (!started || paused) return;
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const q = examQuestions[currentIndex];
      if (!q) return;
      if (['1', '2', '3', '4'].includes(e.key)) {
        setAnswers((prev) => ({ ...prev, [q.id]: OPTION_KEYS[Number(e.key) - 1] }));
        setLastSavedAt(new Date());
      } else if (e.key === 'ArrowRight') {
        setCurrentIndex((i) => Math.min(examQuestions.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setCurrentIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [started, paused, examQuestions, currentIndex]);

  // Compute unique topics present in current exam (fallback when no fixed sections)
  const examTopics = useMemo(() => {
    const map = new Map();
    for (const q of examQuestions) {
      const t = q.topic || 'General';
      map.set(t, (map.get(t) || 0) + 1);
    }
    return Array.from(map.entries());
  }, [examQuestions]);

  const examSections = useMemo(() => getExamSections(cfg, examQuestions), [cfg, examQuestions]);
  const showSectionTabs = examSections.length > 1;

  // Palette questions filtered by active section tab (keeps original index!)
  const paletteItems = useMemo(() => {
    return examQuestions
      .map((q, idx) => ({ q, idx }))
      .filter(({ q }) => {
        if (activeSectionTopic === 'ALL') return true;
        const section = examSections.find((s) => s.key === activeSectionTopic);
        if (section) return questionBelongsToSection(q, section);
        return (q.topic || 'General') === activeSectionTopic;
      })
      .filter(({ q }) => {
        const hasAns = !!answers[q.id];
        const isMarked = !!marked[q.id];
        if (paletteFilter === 'answered') return hasAns;
        if (paletteFilter === 'unanswered') return !hasAns;
        if (paletteFilter === 'marked') return isMarked;
        return true;
      });
  }, [examQuestions, activeSectionTopic, examSections, answers, marked, paletteFilter]);

  function handleStartSubmit(e) {
    e.preventDefault();
    if (filteredPool.length === 0) return;
    const effectiveCount =
      countMode === 'all'
        ? filteredPool.length
        : Math.min(Math.max(1, Number(customCount) || 1), filteredPool.length);

    const selected = filteredPool.slice(0, effectiveCount);
    beginExam(selected, Number(durationMinutes) || selected.length);
  }

  function handleSectionTab(tabKey) {
    setActiveSectionTopic(tabKey);
    if (tabKey === 'ALL') return;
    const section = examSections.find((s) => s.key === tabKey);
    const firstIdx = examQuestions.findIndex((q) => {
      if (section) return questionBelongsToSection(q, section);
      return (q.topic || 'General') === tabKey;
    });
    if (firstIdx !== -1) setCurrentIndex(firstIdx);
  }

  function handleResetAttempt() {
    if (
      !window.confirm(
        'Reset all selected answers and review marks for this attempt?'
      )
    ) {
      return;
    }
    setAnswers({});
    setMarked({});
    setVisited(examQuestions[0] ? { [examQuestions[0].id]: true } : {});
    setCurrentIndex(0);
    setLastSavedAt(new Date());
  }

  if (questions.length === 0 && !started) {
    return (
      <div className="page">
        <EmptyState
          icon="bookOpen"
          title="No Questions Available"
          description="Upload a PYQ paper PDF and answer key PDF first to build your question bank, then configure your timed mock test."
          action={
            <button type="button" onClick={onGoToUpload} className="btn btn-primary">
              <Icon name="upload" size={16} /> Upload PDFs
            </button>
          }
        />
      </div>
    );
  }

  if (!started) {
    const effectiveCount =
      countMode === 'all'
        ? filteredPool.length
        : Math.min(Math.max(1, Number(customCount) || 1), filteredPool.length);

    return (
      <div className="page">
        <PageHeader
          eyebrow="Step 03 · Exam Configuration"
          icon="play"
          title="Start Mock Test"
          subtitle={`Configure your timed ${cfg.brand} CBT session for ${cfg.name}. Your progress autosaves automatically so you can resume anytime.`}
        />

        <div className="grid gap-5 lg:grid-cols-[1.25fr_0.85fr] animate-fade-up stagger-1">
          <form onSubmit={handleStartSubmit} className="card overflow-hidden">
            <div className="flex items-center gap-2.5 border-b border-slate-100 bg-gradient-to-r from-[#f8fbff] to-white px-6 py-4">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0b1f3a] text-amber-400">
                <Icon name="sliders" size={17} />
              </span>
              <h2 className="text-sm font-bold text-slate-900">Session Settings</h2>
            </div>

            <div className="space-y-5 p-6">
              <div>
                <label htmlFor="topic-filter" className="label flex items-center gap-1.5">
                  <Icon name="filter" size={14} className="text-slate-400" /> Topic Filter (optional)
                </label>
                <select
                  id="topic-filter"
                  value={selectedTopic}
                  onChange={(e) => {
                    setSelectedTopic(e.target.value);
                    setDurationTouched(false);
                  }}
                  className="select"
                >
                  <option value="ALL">All topics ({questions.length} questions)</option>
                  {topics.map((topic) => {
                    const count = questions.filter(
                      (q) => (q.topic || 'General') === topic
                    ).length;
                    return (
                      <option key={topic} value={topic}>
                        {topic} ({count} questions)
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <span className="label">Number of Questions</span>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCountMode('all');
                      setDurationTouched(false);
                    }}
                    className={`flex items-center justify-between rounded-[11px] border p-3.5 text-left transition-all ${
                      countMode === 'all'
                        ? 'border-blue-500 bg-blue-50/60 ring-1 ring-blue-500/30'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900">All questions</p>
                      <p className="text-[11px] text-slate-500">Complete filtered pool</p>
                    </div>
                    <span className="num rounded-lg bg-[#0b1f3a] px-2.5 py-1 text-xs font-bold text-white">
                      {filteredPool.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCountMode('custom');
                      setDurationTouched(false);
                    }}
                    className={`flex items-center justify-between rounded-[11px] border p-3.5 text-left transition-all ${
                      countMode === 'custom'
                        ? 'border-blue-500 bg-blue-50/60 ring-1 ring-blue-500/30'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900">Custom count</p>
                      <p className="text-[11px] text-slate-500">First N questions</p>
                    </div>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, filteredPool.length)}
                      aria-label="Custom question count"
                      value={customCount}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        setCountMode('custom');
                        setCustomCount(e.target.value);
                      }}
                      className="input num w-20 py-1 text-center text-xs font-bold"
                    />
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="timer-duration" className="label flex items-center gap-1.5">
                  <Icon name="clock" size={14} className="text-slate-400" /> Timer Duration (minutes)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="timer-duration"
                    type="number"
                    min={1}
                    max={360}
                    value={durationMinutes}
                    onChange={(e) => {
                      setDurationTouched(true);
                      setDurationMinutes(e.target.value);
                    }}
                    className="input num w-28 font-bold"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[30, 60, 120, 180].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setDurationTouched(true);
                          setDurationMinutes(preset);
                        }}
                        className={`chip num text-[11px] ${
                          Number(durationMinutes) === preset ? 'chip-active' : ''
                        }`}
                      >
                        {preset === 180 ? '3 hr' : `${preset} min`}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="hint mt-1.5">
                  Suggested: {getDefaultDurationMinutes(cfg, Math.max(1, effectiveCount))} min for {effectiveCount} question{effectiveCount === 1 ? '' : 's'} ({cfg.durationMinutes} min / {cfg.targetQuestions} Q target, {`+${formatMarks(cfg.marksCorrect)} / ${Number(cfg.marksWrong) < 0 ? formatMarks(cfg.marksWrong) : '0'}`}).
                </p>
              </div>

              <button
                type="submit"
                disabled={filteredPool.length === 0}
                className="btn btn-primary btn-lg w-full py-3"
              >
                <Icon name="play" size={16} /> Begin Mock Test <Icon name="arrowRight" size={15} />
              </button>
            </div>
          </form>

          {/* Right summary panel */}
          <div className="space-y-4">
            <div className="relative overflow-hidden rounded-[14px] bg-gradient-to-br from-[#0b1f3a] via-[#102947] to-[#163356] p-6 text-white shadow-md">
              <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-blue-500/10 blur-2xl" />
              <div className="relative">
                <div className="flex items-center gap-2 text-amber-300">
                  <Icon name="shield" size={16} />
                  <span className="eyebrow">Exam Summary</span>
                </div>
                <h3 className="mt-3 text-lg font-bold tracking-tight">{cfg.title}</h3>
                <p className="mt-1 text-xs text-slate-300">{cfg.subtitle}</p>

                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-[10px] border border-white/10 bg-white/8 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-300">Questions</p>
                    <p className="num mt-1 text-xl font-bold">{effectiveCount}</p>
                  </div>
                  <div className="rounded-[10px] border border-white/10 bg-white/8 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-300">Duration</p>
                    <p className="num mt-1 text-xl font-bold">{durationMinutes || 0} <span className="text-xs font-medium text-slate-300">min</span></p>
                  </div>
                </div>

                <div className="mt-5 space-y-2 border-t border-white/10 pt-4 text-xs text-slate-300">
                  <div className="flex items-center justify-between">
                    <span>Marking scheme</span>
                    <span className="font-semibold text-emerald-300">+{formatMarks(cfg.marksCorrect)} / {Number(cfg.marksWrong) < 0 ? formatMarks(cfg.marksWrong) : '0'}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Question palette</span>
                    <span className="font-semibold text-white">5 CBT states</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Autosave</span>
                    <span className="font-semibold text-white">Enabled</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="card p-4">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                <Icon name="info" size={14} className="text-blue-600" /> Before you begin
              </p>
              <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600">
                <li className="flex items-start gap-2"><Icon name="check" size={13} className="mt-0.5 text-emerald-600" /> Use <strong>Pause / Resume</strong> on the countdown timer anytime.</li>
                <li className="flex items-start gap-2"><Icon name="check" size={13} className="mt-0.5 text-emerald-600" /> <strong>Mark for Review</strong> to revisit flagged questions later.</li>
                <li className="flex items-start gap-2"><Icon name="check" size={13} className="mt-0.5 text-emerald-600" /> Keyboard shortcuts: <kbd className="code-chip">1</kbd>–<kbd className="code-chip">4</kbd> select option, <kbd className="code-chip">←</kbd> <kbd className="code-chip">→</kbd> navigate.</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const currentQuestion = examQuestions[currentIndex];
  const selectedOption = answers[currentQuestion.id] || '';
  const isLowTime = timeLeft <= 60;

  // Compute exact 5 NTA CBT status counts
  let countAnswered = 0;
  let countNotAnswered = 0;
  let countMarkedReview = 0;
  let countAnsAndReview = 0;
  let countNotVisited = 0;

  for (const q of examQuestions) {
    const hasAns = !!answers[q.id];
    const isQMarked = !!marked[q.id];
    const isQVisited = !!visited[q.id];

    if (hasAns && isQMarked) countAnsAndReview++;
    else if (isQMarked) countMarkedReview++;
    else if (hasAns) countAnswered++;
    else if (isQVisited) countNotAnswered++;
    else countNotVisited++;
  }

  function selectOption(optionKey) {
    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: optionKey }));
    setLastSavedAt(new Date());
  }

  function clearResponse() {
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[currentQuestion.id];
      return next;
    });
    setLastSavedAt(new Date());
  }

  function goNext() {
    if (currentIndex < examQuestions.length - 1) {
      setCurrentIndex(currentIndex + 1);
    }
  }

  function handleSaveAndNext() {
    setMarked((prev) => {
      if (!prev[currentQuestion.id]) return prev;
      const next = { ...prev };
      delete next[currentQuestion.id];
      return next;
    });
    setLastSavedAt(new Date());
    goNext();
  }

  function handleMarkForReviewAndNext() {
    setMarked((prev) => ({ ...prev, [currentQuestion.id]: true }));
    setLastSavedAt(new Date());
    goNext();
  }

  const todayFormatted = new Date().toLocaleDateString('en-GB');

  return (
    <div className="min-h-screen bg-[#f0f4f9] select-none">
      {/* CBT Exam Header */}
      <header className="sticky top-0 z-30 no-print">
        <div className="bg-gradient-to-r from-[#071426] via-[#0b1f3a] to-[#102947] text-white shadow-[0_6px_24px_-12px_rgba(7,20,38,0.7)]">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            <div className="flex items-center gap-3">
              <BrandMark brand={cfg.brand} />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold tracking-tight sm:text-base">
                    {cfg.title}
                  </span>
                  <span className="hidden rounded-full border border-amber-400/35 bg-amber-400/12 px-2.5 py-0.5 text-[11px] font-medium text-amber-200 md:inline-block">
                    {examTopics.length === 1
                      ? examTopics[0][0]
                      : `${examQuestions.length} Questions`}
                  </span>
                </div>
                <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-300">
                  <Icon name="shield" size={11} className="text-emerald-400" />
                  {cfg.subtitle}
                  <span className="text-slate-500">|</span> Candidate: <strong className="text-white">Mock Learner</strong>
                  <span className="text-slate-500">|</span> {todayFormatted}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      'Leave this active test and go to Upload PDFs?'
                    )
                  ) {
                    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen(); } catch {}
                    setStarted(false);
                    saveActiveAttempt(null);
                    onGoToUpload();
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-[9px] bg-amber-400 px-3 py-1.5 text-xs font-bold text-[#0b1f3a] hover:bg-amber-300"
              >
                <Icon name="upload" size={13} /> Import PDF / Key
              </button>

              {/* Dark Timer Box */}
              <div className="flex items-center gap-3 rounded-[12px] border border-white/12 bg-[#061224]/95 px-4 py-2 shadow-inner">
                <span className={`h-2.5 w-2.5 rounded-full ${paused ? 'bg-amber-400' : isLowTime ? 'bg-rose-500 animate-pulse' : 'bg-emerald-400 animate-pulse-dot'}`} />
                <div className="leading-none">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.14em] text-slate-300">Time Left</span>
                  <span
                    className={`num mt-1 block font-mono text-xl font-extrabold tracking-wider sm:text-2xl ${
                      paused ? 'text-amber-400' : isLowTime ? 'text-rose-400' : 'text-emerald-300'
                    }`}
                  >
                    {formatTime(timeLeft)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  className="ml-1 inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-white/18"
                >
                  <Icon name={paused ? 'play' : 'pause'} size={11} />
                  {paused ? 'Resume' : 'Pause'}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Sub-Header Section Tabs + Autosave + Submit */}
        <div className="border-b border-slate-200 bg-[#163356] text-white">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6">
            <div className="flex flex-wrap items-center gap-1.5">
              {showSectionTabs ? (
                <>
                  {examSections.map((section) => (
                    <button
                      key={section.key}
                      type="button"
                      onClick={() => handleSectionTab(section.key)}
                      className={`rounded-[8px] px-3.5 py-1.5 text-xs font-semibold transition-all ${
                        activeSectionTopic === section.key
                          ? 'bg-white text-[#0b1f3a] shadow-xs'
                          : 'bg-white/8 text-slate-200 hover:bg-white/15'
                      }`}
                    >
                      {section.label} [{section.count}]
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => handleSectionTab('ALL')}
                    className={`rounded-[8px] px-3.5 py-1.5 text-xs font-semibold transition-all ${
                      activeSectionTopic === 'ALL'
                        ? 'bg-white text-[#0b1f3a] shadow-xs'
                        : 'bg-white/8 text-slate-200 hover:bg-white/15'
                    }`}
                  >
                    All [{examQuestions.length}]
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSectionTab('ALL')}
                  className="rounded-[8px] bg-white px-3.5 py-1.5 text-xs font-bold text-[#0b1f3a] shadow-xs"
                >
                  {cfg.name} [{examQuestions.length}]
                </button>
              )}
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden items-center gap-1.5 text-xs font-medium text-emerald-300 sm:inline-flex">
                <Icon name="checkCircle" size={13} /> Autosaved · <span className="num">{formatClockTime(lastSavedAt)}</span>
              </span>
              <button
                type="button"
                onClick={() => submitExam(false)}
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
              >
                <Icon name="check" size={13} /> Submit Test
              </button>
            </div>
          </div>
        </div>
      </header>

      {violationMsg && (
        <div className="mx-auto mt-3 max-w-[1440px] px-3 sm:px-6">
          <div className="flex items-center justify-between gap-3 rounded-[10px] border border-rose-200 bg-rose-50 px-4 py-3 text-rose-800">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Icon name="alertTriangle" size={16} className="text-rose-600" />
              <span>{violationMsg}</span>
            </div>
            <button type="button" onClick={() => setViolationMsg('')} className="text-xs font-bold text-rose-700 hover:underline">Dismiss</button>
          </div>
        </div>
      )}

      {!isFullscreen && (
        <div className="mx-auto mt-3 max-w-[1440px] px-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Icon name="shield" size={16} className="text-amber-700" />
              <span>Strict test mode: fullscreen required. Tab switching / copy-paste is monitored.</span>
            </div>
            <button type="button" onClick={enterFullscreen} className="btn btn-primary btn-sm">Enter Fullscreen</button>
          </div>
        </div>
      )}

      {/* Main Two-Column Exam Layout */}
      <div className="mx-auto grid max-w-[1440px] gap-3 p-3 sm:gap-4 sm:p-4 sm:px-6 lg:grid-cols-[1fr_360px]">
        {/* Left: Question Panel */}
        <section className="card flex min-h-[420px] sm:min-h-[620px] flex-col justify-between overflow-hidden">
          {/* Question Meta Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/50 px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-[8px] bg-[#0b1f3a] px-3 py-1 text-sm font-bold text-white num shadow-xs">
                Q. {currentQuestion.questionNumber ?? currentIndex + 1}
              </span>
              <span className="chip font-mono text-[11px]">
                QID: {currentQuestion.questionId || '—'}
              </span>
              <span className="badge badge-info">{currentQuestion.topic || 'General'}</span>
            </div>
            <div className="text-xs font-medium text-slate-500">
              Marks: <strong className="text-emerald-600">+{formatMarks(cfg.marksCorrect)}</strong>
              <span className="mx-1.5 text-slate-300">|</span>
              Negative: <strong className={Number(cfg.marksWrong) < 0 ? 'text-rose-600' : 'text-slate-700'}>{Number(cfg.marksWrong) < 0 ? formatMarks(cfg.marksWrong) : '0'}</strong>
            </div>
          </div>

          {/* Question progress */}
          <ProgressBar
            value={((currentIndex + 1) / examQuestions.length) * 100}
            tone="blue"
            className="h-1 rounded-none"
          />

          {/* Question Body & Options */}
          <div className="flex-1 px-5 py-6 sm:px-8 lg:px-10">
            {paused ? (
              <div className="flex min-h-[320px] flex-col items-center justify-center rounded-[14px] border-2 border-dashed border-amber-300 bg-amber-50/60 p-8 text-center animate-pop-in">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
                  <Icon name="pause" size={26} />
                </span>
                <p className="mt-4 text-lg font-bold text-slate-900">Test Paused</p>
                <p className="mt-1 text-sm text-slate-600">
                  The countdown timer is paused. Click Resume to continue your exam.
                </p>
                <button
                  type="button"
                  onClick={() => setPaused(false)}
                  className="btn btn-primary mt-5"
                >
                  <Icon name="play" size={15} /> Resume Test
                </button>
              </div>
            ) : (
              <>
                {/* Pinned Shared Comprehension Passage (if linked) */}
                {currentQuestion.passageId && passages?.[currentQuestion.passageId] && (
                  <div className="mb-6 overflow-hidden rounded-[12px] border border-amber-200 bg-amber-50/60">
                    <div className="flex items-center gap-2 border-b border-amber-200/70 bg-amber-100/60 px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-amber-900">
                      <Icon name="bookOpen" size={13} /> Pinned Comprehension: {passages[currentQuestion.passageId].title}
                    </div>
                    <div className="p-4">
                      {passages[currentQuestion.passageId].imageUrl ? (
                        <div className="overflow-x-auto rounded-lg border border-amber-200 bg-white p-2">
                          <img
                            src={passages[currentQuestion.passageId].imageUrl}
                            alt={passages[currentQuestion.passageId].title}
                            className="mx-auto max-w-full h-auto"
                          />
                        </div>
                      ) : (
                        <p className="max-h-56 overflow-y-auto whitespace-pre-line text-sm leading-relaxed text-slate-800 sm:text-[15px]">
                          {passages[currentQuestion.passageId].text}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <div className="rounded-[14px] border border-slate-200 bg-slate-50/70 p-5 sm:p-6">
                  <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Question</p>
                  {currentQuestion.questionImages && currentQuestion.questionImages.length > 0 ? (
                    <div className="space-y-3">
                      {currentQuestion.questionImages.map((src, i) => (
                        <div key={i} className="overflow-x-auto rounded-[12px] border border-slate-200 bg-white p-3">
                          <img
                            src={src}
                            alt={`Question ${currentQuestion.questionNumber || currentIndex + 1} part ${i + 1}`}
                            className="max-w-full h-auto"
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap text-[17px] font-medium leading-8 text-slate-900 sm:text-[19px]">
                      {currentQuestion.text || <span className="text-slate-400 italic">Question text not available. Use question image/PDF context if present.</span>}
                    </p>
                  )}
                </div>

                <div className="mt-6 space-y-3">
                  {OPTION_KEYS.map((key, idx) => {
                    const optionText = currentQuestion.options[key];
                    if (!optionText) return null;
                    const isSelected = selectedOption === key;

                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => selectOption(key)}
                        className={`group flex w-full items-start gap-4 rounded-[14px] border-2 px-4 py-4 text-left transition-all sm:px-5 ${
                          isSelected
                            ? 'border-blue-600 bg-blue-50 shadow-[0_0_0_3px_rgba(37,99,235,0.10)]'
                            : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                            isSelected ? 'border-blue-600 bg-blue-600' : 'border-slate-300 bg-white group-hover:border-blue-400'
                          }`}
                        >
                          {isSelected && <span className="h-2.5 w-2.5 rounded-full bg-white" />}
                        </span>
                        <span className={`num flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold ${isSelected ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 group-hover:bg-blue-100 group-hover:text-blue-700'}`}>
                          {OPTION_LABELS[key]}
                        </span>
                        <span className="min-w-0 flex-1 pt-0.5 text-[15px] leading-7 text-slate-800 sm:text-base">
                          {!currentQuestion.isImageQuestion && optionText !== OPTION_LABELS[key] ? optionText : <span className="font-medium">{optionText}</span>}
                        </span>
                        {isSelected && <Icon name="checkCircle" size={18} className="mt-1 shrink-0 text-blue-600" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Bottom CBT Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-slate-50/80 px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={handleSaveAndNext} className="btn btn-success btn-sm px-4 py-2">
                <Icon name="save" size={14} /> Save &amp; Next
              </button>
              <button type="button" onClick={handleMarkForReviewAndNext} className="btn btn-sm px-4 py-2 text-white" style={{ background: '#7c3aed' }}>
                <Icon name="flag" size={14} /> Mark for Review &amp; Next
              </button>
              <button
                type="button"
                onClick={() => setMarked((prev) => ({ ...prev, [currentQuestion.id]: !prev[currentQuestion.id] }))}
                className={`btn btn-sm px-4 py-2 ${marked[currentQuestion.id] ? 'btn-secondary border-purple-300 text-purple-700' : 'btn-secondary'}`}
              >
                <Icon name="flag" size={14} /> {marked[currentQuestion.id] ? 'Unmark' : 'Mark'}
              </button>
              <button
                type="button"
                onClick={clearResponse}
                disabled={!selectedOption}
                className="btn btn-secondary btn-sm px-4 py-2"
              >
                <Icon name="rotate" size={14} /> Clear Response
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                disabled={currentIndex === 0}
                className="btn btn-secondary btn-sm px-3 py-2"
              >
                <Icon name="chevronLeft" size={14} /> Previous
              </button>
              <button
                type="button"
                onClick={goNext}
                disabled={currentIndex === examQuestions.length - 1}
                className="btn btn-primary btn-sm px-4 py-2"
              >
                Next <Icon name="chevronRight" size={14} />
              </button>
            </div>
          </div>
        </section>

        {/* Right: Candidate Card + Status Legend + Palette */}
        <aside className="card flex flex-col p-4">
          {/* Candidate Mini Card */}
          <div className="flex items-center gap-3 rounded-[11px] bg-gradient-to-r from-[#0b1f3a] to-[#163356] p-3.5 text-white">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[11px] font-extrabold text-[#0b1f3a]">
              {cfg.brand.slice(0, 2)}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">Mock Candidate</p>
              <p className="text-[11px] text-slate-300">{todayFormatted}</p>
              <p className="truncate text-[11px] font-semibold text-amber-300">{cfg.name}</p>
            </div>
          </div>

          {/* 5 Status Legend Cards */}
          <div className="mt-3.5 grid grid-cols-2 gap-2">
            {[
              { count: countAnswered, label: 'Answered', dot: 'bg-emerald-600', chip: 'bg-emerald-600 text-white', icon: 'check' },
              { count: countNotAnswered, label: 'Not Answered', dot: 'bg-rose-500', chip: 'bg-rose-500 text-white', icon: 'x' },
              { count: countMarkedReview, label: 'Marked Review', dot: 'bg-purple-600', chip: 'bg-purple-600 text-white', icon: 'flag' },
              { count: countAnsAndReview, label: 'Ans & Review', dot: 'bg-purple-600', chip: 'bg-purple-600 text-white', dot2: true },
            ].map((item) => (
              <div key={item.label} className="flex items-center gap-2 rounded-[9px] border border-slate-200 bg-white px-2.5 py-2">
                <span className={`relative num inline-flex h-6 min-w-[26px] items-center justify-center rounded-md px-1 text-xs font-bold ${item.chip}`}>
                  {item.count}
                  {item.dot2 && <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-white bg-emerald-400" />}
                </span>
                <span className="text-[11px] font-medium text-slate-700">{item.label}</span>
              </div>
            ))}

            <div className="col-span-2 flex items-center justify-between rounded-[9px] border border-slate-200 bg-slate-50 px-2.5 py-2">
              <div className="flex items-center gap-2">
                <span className="num inline-flex h-6 min-w-[26px] items-center justify-center rounded-md border border-slate-300 bg-white px-1 text-xs font-bold text-slate-600">
                  {countNotVisited}
                </span>
                <span className="text-[11px] font-medium text-slate-700">Not Visited</span>
              </div>
              <span className="num text-[11px] font-bold text-slate-500">Total: {examQuestions.length}</span>
            </div>
          </div>

          {/* Palette Header */}
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5">
            <h2 className="text-xs font-bold text-slate-900">
              {activeSectionTopic === 'ALL'
                ? 'Question Palette'
                : `${getSectionLabel(examSections, activeSectionTopic)} Palette`}
            </h2>
            <button
              type="button"
              onClick={handleResetAttempt}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline"
            >
              <Icon name="rotate" size={11} /> Reset
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'All' },
              { id: 'unanswered', label: 'Unanswered' },
              { id: 'marked', label: 'Marked' },
              { id: 'answered', label: 'Answered' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setPaletteFilter(f.id)}
                className={`rounded-md px-2 py-1 text-[10px] font-semibold border ${paletteFilter === f.id ? 'bg-[#0b1f3a] text-white border-[#0b1f3a]' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* 5-Column Question Grid */}
          <div className="mt-2.5 grid max-h-[260px] sm:max-h-[340px] grid-cols-5 gap-2 overflow-y-auto pr-1">
            {paletteItems.map(({ q, idx }) => {
              const hasAns = !!answers[q.id];
              const isQMarked = !!marked[q.id];
              const isQVisited = !!visited[q.id];
              const isCurrent = idx === currentIndex;

              let cls = 'border-slate-300 bg-[#eef2f7] text-slate-700 hover:bg-slate-200';
              if (isQMarked) {
                cls = 'border-purple-700 bg-purple-600 text-white hover:bg-purple-700';
              } else if (hasAns) {
                cls = 'border-emerald-700 bg-emerald-600 text-white hover:bg-emerald-700';
              } else if (isQVisited) {
                cls = 'border-rose-600 bg-rose-500 text-white hover:bg-rose-600';
              }

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  title={`Question ${idx + 1}`}
                  className={`num relative h-9 rounded-[8px] border text-xs font-bold transition-all ${cls} ${
                    isCurrent ? 'ring-2 ring-amber-400 ring-offset-1' : ''
                  }`}
                >
                  {idx + 1}
                  {hasAns && isQMarked && (
                    <span className="absolute bottom-0.5 right-0.5 h-2 w-2 rounded-full border border-white bg-emerald-400" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Full-width Bottom Submit Button */}
          <button
            type="button"
            onClick={() => submitExam(false)}
            className="btn btn-primary mt-4 w-full py-2.5"
          >
            <Icon name="checkCircle" size={16} /> Review Summary &amp; Submit Exam
          </button>
        </aside>
      </div>
    </div>
  );
}
