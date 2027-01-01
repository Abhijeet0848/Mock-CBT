import React, { useMemo, useState } from 'react';
import {
  computeExamScore,
  gradeQuestion,
  buildResultCsv,
  downloadFile,
} from '../lib/scoring.js';
import { formatAcceptedOptions } from '../lib/pdfParser.js';
import { normalizeExamConfig, formatMarks, getMarkingLabel } from '../lib/examConfig.js';
import Icon from './Icons.jsx';
import { ProgressBar, SegmentedTabs, SearchField, StatCard } from './ui.jsx';

function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function ScoreRing({ percentage }) {
  const r = 54;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, percentage || 0));
  return (
    <div className="relative h-32 w-32 shrink-0">
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
        <circle cx="64" cy="64" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="10" />
        <circle
          cx="64" cy="64" r={r}
          fill="none"
          stroke="#fbbf24"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct / 100)}
          style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(0.22,1,0.36,1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-white">
        <span className="num text-2xl font-extrabold tracking-tight">{Math.round(pct)}%</span>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">Score</span>
      </div>
    </div>
  );
}

function getOutcomeStyles(cfg) {
  const correctMark = `+${formatMarks(cfg.marksCorrect)}`;
  const wrongMark = Number(cfg.marksWrong) === 0 ? '0' : formatMarks(cfg.marksWrong);
  return {
    correct: { card: 'border-emerald-200 bg-emerald-50/50', badge: 'bg-emerald-100 text-emerald-800', bar: 'bg-emerald-500', label: `Correct (${correctMark})` },
    wrong: { card: 'border-rose-200 bg-rose-50/50', badge: 'bg-rose-100 text-rose-800', bar: 'bg-rose-500', label: `Wrong (${wrongMark})` },
    key_pending: { card: 'border-amber-200 bg-amber-50/50', badge: 'bg-amber-100 text-amber-800', bar: 'bg-amber-500', label: 'Key Pending' },
    unattempted: { card: 'border-slate-200 bg-white', badge: 'bg-slate-100 text-slate-700', bar: 'bg-slate-400', label: 'Unattempted' },
  };
}

export default function ResultPage({ result, examConfig, onRetake, onBackToBank }) {
  const [reviewFilter, setReviewFilter] = useState('all');
  const [query, setQuery] = useState('');
  const cfg = useMemo(() => normalizeExamConfig(result.examConfig || examConfig), [result, examConfig]);
  const outcomeStyles = useMemo(() => getOutcomeStyles(cfg), [cfg]);

  const stats = useMemo(
    () => result.stats || computeExamScore(result.questions, result.answers, cfg),
    [result, cfg]
  );

  const reviewed = useMemo(() => {
    const q = query.trim().toLowerCase();
    return result.questions
      .map((question, idx) => ({
        question,
        idx,
        myAns: result.answers[question.id],
        outcome: gradeQuestion(question, result.answers[question.id]),
      }))
      .filter(({ question, outcome }) => {
        if (reviewFilter !== 'all' && outcome !== reviewFilter) return false;
        if (!q) return true;
        return (
          String(question.questionNumber).includes(q) ||
          (question.questionId || '').toLowerCase().includes(q) ||
          (question.text || '').toLowerCase().includes(q) ||
          (question.topic || '').toLowerCase().includes(q)
        );
      });
  }, [result, reviewFilter, query]);

  function handleExportJson() {
    const payload = {
      exam: { name: cfg.name, title: cfg.title, marking: getMarkingLabel(cfg) },
      submittedAt: result.submittedAt,
      timeTakenSeconds: result.timeTakenSeconds,
      scores: {
        sections: (stats.sections || []).map((s) => ({ label: s.label, score: s.score, maxMarks: s.maxMarks })),
        total: `${stats.totalScore}/${stats.dynamicMaxMarks}`,
        percentage: stats.percentage,
        keyPending: stats.keyPending,
      },
      topicAnalysis: stats.focusAreas,
      responses: result.questions.map((q) => ({
        questionNumber: q.questionNumber,
        questionId: q.questionId || '',
        topic: q.topic || 'General',
        myAnswer: result.answers[q.id] || null,
        acceptedOptions: q.acceptedOptions || [],
        dropped: !!q.dropped,
        outcome: gradeQuestion(q, result.answers[q.id]),
      })),
    };
    downloadFile(
      `mock-result-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
  }

  function handleExportCsv() {
    const csv = buildResultCsv(result, stats, cfg);
    downloadFile(
      `mock-result-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
  }

  function handleExportWrongCsv() {
    const csv = buildResultCsv(result, stats, cfg, { onlyWrong: true });
    downloadFile(
      `mock-result-wrong-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
  }

  function handlePrint() {
    window.print();
  }

  return (
    <div className="page">
      {/* Action bar */}
      <div className="page-header no-print">
        <div>
          <div className="mb-2 flex items-center gap-2 text-blue-700">
            <Icon name="trophy" size={14} />
            <span className="eyebrow">Performance Report</span>
          </div>
          <h1 className="page-title">Test Result</h1>
          <p className="page-subtitle">
            Submitted {new Date(result.submittedAt).toLocaleString()} · Time taken{' '}
            <strong className="text-slate-700">{formatDuration(result.timeTakenSeconds)}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleExportJson} className="btn btn-secondary btn-sm">
            <Icon name="fileJson" size={14} /> JSON
          </button>
          <button type="button" onClick={handleExportCsv} className="btn btn-secondary btn-sm">
            <Icon name="download" size={14} /> CSV
          </button>
          <button type="button" onClick={handleExportWrongCsv} className="btn btn-secondary btn-sm">
            <Icon name="download" size={14} /> Wrong Only CSV
          </button>
          <button type="button" onClick={handlePrint} className="btn btn-secondary btn-sm">
            <Icon name="printer" size={14} /> Print
          </button>
          <button type="button" onClick={onBackToBank} className="btn btn-secondary btn-sm">
            <Icon name="book" size={14} /> Question Bank
          </button>
          <button type="button" onClick={() => onRetake(result.questions)} className="btn btn-primary btn-sm">
            <Icon name="rotate" size={14} /> Retake Test
          </button>
          <button
            type="button"
            onClick={() => {
              const wrong = result.questions.filter((q) => {
                const a = result.answers[q.id];
                const accepted = Array.isArray(q.acceptedOptions) && q.acceptedOptions.length > 0 ? q.acceptedOptions : (q.answer ? [({A:1,B:2,C:3,D:4}[q.answer]||0)] : []);
                if (q.dropped || accepted.length === 0) return false;
                const my = ({A:1,B:2,C:3,D:4}[a]||0);
                return my === 0 || !accepted.includes(my);
              });
              if (wrong.length === 0) { window.alert('No wrong/unanswered questions to retake.'); return; }
              onRetake(wrong);
            }}
            className="btn btn-secondary btn-sm"
          >
            <Icon name="rotate" size={14} /> Retake Wrong Only
          </button>
        </div>
      </div>

      {/* Print-only title */}
      <div className="hidden print:mb-4 print:block">
        <h1 className="text-xl font-bold">{cfg.title} — Result Report</h1>
        <p className="text-xs text-slate-600">
          Submitted: {new Date(result.submittedAt).toLocaleString()} | Time taken:{' '}
          {formatDuration(result.timeTakenSeconds)}
        </p>
      </div>

      {/* Hero score banner */}
      <div className="relative overflow-hidden rounded-[16px] bg-gradient-to-br from-[#071426] via-[#0b1f3a] to-[#163356] p-4 sm:p-6 text-white shadow-md animate-fade-up">
        <div className="absolute -right-16 -top-20 h-64 w-64 rounded-full bg-blue-500/12 blur-3xl" />
        <div className="absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-amber-400/8 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 text-amber-300">
              <Icon name="trophy" size={16} />
              <span className="eyebrow">Total Score ({getMarkingLabel(cfg)})</span>
            </div>
            <p className="num mt-3 text-4xl font-extrabold tracking-tight sm:text-6xl">
              {stats.totalScore}
              <span className="ml-1 text-xl font-medium text-slate-400">/ {stats.dynamicMaxMarks}</span>
            </p>
            <p className="mt-2 text-sm text-slate-300">
              {stats.correct} correct · {stats.wrong} wrong · {stats.unattempted} unattempted · {stats.keyPending} key pending
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <span className="rounded-full border border-white/15 bg-white/8 px-3 py-1 text-xs font-semibold text-slate-200">
                <Icon name="clock" size={12} className="mr-1 inline text-amber-300" />
                {formatDuration(result.timeTakenSeconds)}
              </span>
              <span className="rounded-full border border-white/15 bg-white/8 px-3 py-1 text-xs font-semibold text-slate-200">
                <Icon name="list" size={12} className="mr-1 inline text-blue-300" />
                {stats.totalQuestions} questions
              </span>
            </div>
          </div>
          <ScoreRing percentage={stats.percentage} />
        </div>
      </div>

      {/* Section breakdown */}
      {(stats.sections || []).length > 0 && (
        <div className={`mt-4 grid gap-3 animate-fade-up stagger-1 ${(stats.sections || []).length > 1 ? 'sm:grid-cols-2' : ''}`}>
          {(stats.sections || []).map((section, i) => {
            const tones = ['blue', 'purple', 'emerald', 'amber'];
            const tone = tones[i % tones.length];
            const pct = section.maxMarks ? Math.round((section.score / section.maxMarks) * 100) : 0;
            return (
              <div key={section.key || section.label} className="card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="flex items-center gap-1.5 text-xs font-bold text-slate-600">
                      <Icon name="layers" size={14} className={tone === 'purple' ? 'text-purple-600' : tone === 'emerald' ? 'text-emerald-600' : tone === 'amber' ? 'text-amber-600' : 'text-blue-600'} />
                      {section.label}{section.from && section.to ? ` (Q.${section.from}–${section.to})` : ''}
                    </p>
                    <p className="num mt-1.5 text-2xl font-bold text-slate-900">
                      {section.score}
                      <span className="text-sm font-medium text-slate-400"> / {section.maxMarks}</span>
                    </p>
                  </div>
                  <span className="badge badge-info num">{pct}%</span>
                </div>
                <div className="mt-3">
                  <ProgressBar value={pct} tone={tone} />
                </div>
                <p className="mt-2 text-[11px] text-slate-500">
                  <strong className="text-emerald-700">{section.correct}</strong> correct ·{' '}
                  <strong className="text-rose-700">{section.wrong}</strong> wrong ·{' '}
                  <strong className="text-amber-700">{section.keyPending}</strong> key pending
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Outcome Count Cards */}
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 animate-fade-up stagger-2">
        <StatCard label="Correct" value={stats.correct} sub={`+${formatMarks(cfg.marksCorrect)} each`} icon="checkCircle" tone="emerald" />
        <StatCard label="Wrong" value={stats.wrong} sub="0 marks" icon="x" tone="rose" />
        <StatCard label="Unattempted" value={stats.unattempted} sub="Not answered" icon="clock" tone="slate" />
        <StatCard label="Key Pending" value={stats.keyPending} sub="Awaiting official key" icon="alertTriangle" tone="amber" />
      </div>

      {/* Focus Areas */}
      {stats.focusAreas.length > 0 && (
        <div className="mt-5 flex items-start gap-3 rounded-[12px] border border-amber-200 bg-amber-50/80 p-4 animate-pop-in">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-amber-100 text-amber-700">
            <Icon name="target" size={19} />
          </span>
          <div className="min-w-0">
            <h2 className="text-xs font-bold uppercase tracking-wider text-amber-900">Focus Areas</h2>
            <p className="mt-1 text-sm text-amber-950">
              Focus more on <strong>{stats.focusAreas[0].topic} ({stats.focusAreas[0].accuracy}% accuracy)</strong>
            </p>
            {stats.focusAreas.length > 1 && (
              <ul className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-xs text-amber-800">
                {stats.focusAreas.slice(1).map((item) => (
                  <li key={item.topic}>
                    {item.topic} — <strong>{item.accuracy}%</strong> ({item.correct}/{item.attempted} correct)
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Topic-wise Breakdown */}
      {stats.focusAreas.length > 0 && (
        <div className="mt-7">
          <h2 className="flex items-center gap-2 text-base font-bold tracking-tight text-slate-900">
            <Icon name="chart" size={17} className="text-blue-600" /> Topic-wise Analysis
          </h2>
          <div className="card mt-3 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th className="min-w-[180px]">Topic</th>
                    <th className="whitespace-nowrap">Attempted</th>
                    <th className="whitespace-nowrap">Correct</th>
                    <th className="whitespace-nowrap">Wrong</th>
                    <th className="whitespace-nowrap">Key Pending</th>
                    <th className="min-w-[160px]">Accuracy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stats.focusAreas.map((row) => (
                    <tr key={row.topic}>
                      <td className="font-semibold text-slate-900">{row.topic}</td>
                      <td className="num text-slate-700">{row.attempted}</td>
                      <td className="num font-semibold text-emerald-700">{row.correct}</td>
                      <td className="num font-semibold text-rose-700">{row.wrong}</td>
                      <td className="num text-amber-700">{row.keyPending}</td>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <ProgressBar
                            value={row.accuracy}
                            tone={row.accuracy >= 70 ? 'emerald' : row.accuracy >= 40 ? 'amber' : 'rose'}
                            className="h-1.5 flex-1"
                          />
                          <span className="num w-9 text-right text-xs font-bold text-slate-800">{row.accuracy}%</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Question-by-Question Review */}
      <div className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-base font-bold tracking-tight text-slate-900">
            <Icon name="list" size={17} className="text-blue-600" /> Question-by-Question Review
          </h2>
          <div className="flex flex-wrap items-center gap-2 no-print">
            <SegmentedTabs
              active={reviewFilter}
              onChange={setReviewFilter}
              tabs={[
                { id: 'all', label: 'All', count: result.questions.length },
                { id: 'correct', label: 'Correct', count: stats.correct },
                { id: 'wrong', label: 'Wrong', count: stats.wrong },
                { id: 'unattempted', label: 'Skipped', count: stats.unattempted },
                { id: 'key_pending', label: 'Pending', count: stats.keyPending },
              ]}
            />
            <SearchField value={query} onChange={setQuery} placeholder="Search…" className="w-44" />
          </div>
        </div>

        <div className="mt-3 space-y-2.5">
          {reviewed.map(({ question: q, idx, myAns, outcome }) => {
            const keyLabel = q.dropped
              ? `DROPPED (+${formatMarks(cfg.marksCorrect)} to all)`
              : formatAcceptedOptions(q.acceptedOptions, q.answer);
            const style = outcomeStyles[outcome] || outcomeStyles.unattempted;

            return (
              <div key={q.id} className={`overflow-hidden rounded-[12px] border ${style.card}`}>
                <div className={`h-1 w-full ${style.bar}`} />
                <div className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-[#0b1f3a] px-2 py-0.5 text-xs font-bold text-white num">
                        Q.{q.questionNumber ?? idx + 1}
                      </span>
                      {q.questionId && (
                        <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200">
                          {q.questionId}
                        </span>
                      )}
                      <span className="chip text-[10px] py-0.5">{q.topic || 'General'}</span>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${style.badge}`}>
                      {style.label}
                    </span>
                  </div>

                  <p className="mt-2.5 text-sm font-medium leading-relaxed text-slate-900">{q.text}</p>

                  <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-xs text-slate-700">
                    <span>
                      My answer:{' '}
                      <strong className={
                        !myAns
                          ? 'text-slate-500'
                          : outcome === 'correct'
                          ? 'text-emerald-700'
                          : outcome === 'wrong'
                          ? 'text-rose-700'
                          : 'text-amber-700'
                      }>
                        {myAns
                          ? `${myAns}${q.options[myAns] ? ` — ${q.options[myAns]}` : ''}`
                          : 'None'}
                      </strong>
                    </span>
                    <span>
                      Official key(s): <strong className="text-emerald-700">{keyLabel}</strong>
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
          {reviewed.length === 0 && (
            <div className="rounded-[12px] border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              No questions match the selected filter.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
