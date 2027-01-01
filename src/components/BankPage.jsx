import React, { useMemo, useState } from 'react';
import { formatAcceptedOptions } from '../lib/pdfParser.js';
import { downloadFile } from '../lib/scoring.js';
import { normalizeExamConfig, getExamSections } from '../lib/examConfig.js';
import Icon from './Icons.jsx';
import ParseDiagnosticsModal from './ParseDiagnosticsModal.jsx';
import { EmptyState, PageHeader, SearchField, SegmentedTabs, StatCard } from './ui.jsx';

export default function BankPage({
  questions,
  passages,
  diagnostics,
  examConfig,
  onUpdateQuestion,
  onDeleteQuestion,
  onRemoveDuplicates,
  onClearAll,
  onImportBackup,
  onGoToUpload,
  onStartTest,
}) {
  const cfg = normalizeExamConfig(examConfig);
  const [diagOpen, setDiagOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [topicFilter, setTopicFilter] = useState('ALL');
  const [paperFilter, setPaperFilter] = useState('ALL');

  const topicCounts = useMemo(() => {
    const counts = new Map();
    for (const q of questions) {
      const topic = q.topic || 'General';
      counts.set(topic, (counts.get(topic) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [questions]);

  const sections = useMemo(() => getExamSections(cfg, questions), [cfg, questions]);
  const summary = useMemo(() => {
    let keyed = 0;
    for (const q of questions) {
      if (q.dropped || (q.acceptedOptions?.length ?? (q.answer ? 1 : 0)) > 0) keyed++;
    }
    return { keyed, passages: Object.keys(passages || {}).length };
  }, [questions, passages]);

  const visibleQuestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return questions.filter((item) => {
      if (paperFilter !== 'ALL' && sections.length > 1) {
        const idx = Number(paperFilter) - 1;
        const sec = sections[idx];
        if (sec) {
          const qNo = Number(item.questionNumber) || 0;
          if (!(qNo >= sec.from && qNo <= sec.to)) return false;
        }
      }
      if (topicFilter !== 'ALL' && (item.topic || 'General') !== topicFilter) return false;
      if (!q) return true;
      return (
        String(item.questionNumber).includes(q) ||
        (item.questionId || '').toLowerCase().includes(q) ||
        (item.text || '').toLowerCase().includes(q) ||
        (item.topic || '').toLowerCase().includes(q) ||
        Object.values(item.options || {}).some((v) => (v || '').toLowerCase().includes(q))
      );
    });
  }, [questions, query, topicFilter, paperFilter, sections]);

  function handleClear() {
    if (
      window.confirm(
        `Are you sure you want to delete all ${questions.length} saved questions and passages?`
      )
    ) {
      onClearAll();
    }
  }

  async function handleRemoveDuplicates() {
    if (!onRemoveDuplicates) return;
    const removed = await onRemoveDuplicates();
    if (removed > 0) window.alert(`Removed ${removed} duplicate question${removed === 1 ? '' : 's'}.`);
    else window.alert('No duplicates found.');
  }

  function handleExportJson() {
    downloadFile(
      `question-bank-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify({ exam: cfg.name, examConfig: cfg, questions, passages, meta: diagnostics, exportedAt: new Date().toISOString() }, null, 2),
      'application/json'
    );
  }

  async function handleImportBackupFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportBackup) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      if (!Array.isArray(json.questions)) throw new Error('Invalid backup: questions array missing.');
      await onImportBackup(json);
      window.alert(`Imported backup: ${json.questions.length} questions.`);
    } catch (err) {
      window.alert(`Backup import failed: ${err?.message || 'Invalid file'}`);
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Your Library"
        icon="book"
        title="Question Bank"
        subtitle={`Browse and manage saved questions for ${cfg.name}. Edit flagged entries before starting a timed mock test.`}
        actions={
          questions.length > 0 && (
            <>
              <button type="button" onClick={() => setDiagOpen(true)} className="btn btn-secondary btn-sm">
                <Icon name="sliders" size={14} /> Diagnostics
              </button>
              <button type="button" onClick={handleExportJson} className="btn btn-secondary btn-sm">
                <Icon name="download" size={14} /> Export JSON
              </button>
              <label className="btn btn-secondary btn-sm cursor-pointer">
                <Icon name="upload" size={14} /> Import Backup
                <input type="file" accept="application/json,.json" className="hidden" onChange={handleImportBackupFile} />
              </label>
              <button type="button" onClick={handleRemoveDuplicates} className="btn btn-secondary btn-sm">
                <Icon name="filter" size={14} /> Remove Duplicates
              </button>
              <button type="button" onClick={onStartTest} className="btn btn-primary btn-sm">
                <Icon name="play" size={14} /> Start Test
              </button>
              <button type="button" onClick={handleClear} className="btn btn-danger btn-sm">
                <Icon name="trash" size={14} /> Clear All
              </button>
            </>
          )
        }
      />

      {questions.length > 0 && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4 animate-fade-up stagger-1">
            <StatCard label="Total Questions" value={questions.length} sub={`Target: ${cfg.targetQuestions}`} icon="book" tone="navy" />
            <StatCard label="Answer Keys" value={`${summary.keyed}/${questions.length}`} sub={`${summary.passages} shared passages`} icon="key" tone="emerald" />
            {sections.slice(0, 2).map((s, i) => (
              <StatCard key={s.key} label={s.label} value={s.count} sub={`Q.${s.from}–${s.to}`} icon={i === 0 ? 'layers' : 'bookOpen'} tone={i === 0 ? 'blue' : 'purple'} />
            ))}
            {sections.length === 1 && <StatCard label="Topics" value={topicCounts.length} sub="Tagged topics" icon="layers" tone="blue" />}
          </div>

          {/* Filters */}
          <div className="card mb-4 p-3.5 animate-fade-up stagger-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {sections.length > 1 ? (
                <SegmentedTabs
                  active={paperFilter}
                  onChange={setPaperFilter}
                  tabs={[
                    { id: 'ALL', label: 'All Sections', count: questions.length },
                    ...sections.map((s, idx) => ({ id: String(idx + 1), label: s.label, count: s.count })),
                  ]}
                />
              ) : (
                <div className="text-xs font-semibold text-slate-600">{cfg.name} · {questions.length} questions</div>
              )}
              <SearchField
                value={query}
                onChange={setQuery}
                placeholder="Search questions, QIDs, topics…"
                className="w-full sm:w-72"
              />
            </div>
            {topicCounts.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
                <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  <Icon name="filter" size={12} /> Topics
                </span>
                <button
                  type="button"
                  onClick={() => setTopicFilter('ALL')}
                  className={`chip ${topicFilter === 'ALL' ? 'chip-active' : ''}`}
                >
                  All
                </button>
                {topicCounts.map(([topic, count]) => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => setTopicFilter(topic)}
                    className={`chip ${topicFilter === topic ? 'chip-active' : ''}`}
                  >
                    {topic}
                    <span className={`num rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      topicFilter === topic ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                    }`}>
                      {count}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {questions.length === 0 ? (
        <EmptyState
          icon="bookOpen"
          title="Your question bank is empty"
          description="Import a question paper PDF and an optional answer key to build your question bank, then launch a timed mock test."
          action={
            <button type="button" onClick={onGoToUpload} className="btn btn-primary">
              <Icon name="upload" size={16} /> Upload PDFs
            </button>
          }
        />
      ) : (
        <div className="card overflow-hidden animate-fade-up stagger-3">
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th className="whitespace-nowrap">Q.No</th>
                  <th className="min-w-[280px]">Question</th>
                  <th className="whitespace-nowrap">Topic</th>
                  <th className="whitespace-nowrap">Accepted Key(s)</th>
                  <th className="whitespace-nowrap text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleQuestions.map((q, index) => (
                  <tr key={q.id}>
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center rounded-md bg-[#0b1f3a] px-2 py-0.5 text-xs font-bold text-white num">
                        Q.{q.questionNumber ?? index + 1}
                      </span>
                      {q.questionId && (
                        <div className="mt-1 font-mono text-[10px] text-blue-700">{q.questionId}</div>
                      )}
                    </td>
                    <td className="text-slate-800 leading-relaxed">
                      {q.text.length > 150 ? `${q.text.slice(0, 150)}…` : q.text}
                    </td>
                    <td className="whitespace-nowrap">
                      <span className="chip text-[11px]">{q.topic || 'General'}</span>
                    </td>
                    <td className="whitespace-nowrap">
                      {q.dropped ? (
                        <span className="badge badge-pending">DROPPED (+2)</span>
                      ) : (
                        <span className="badge badge-ok">
                          <Icon name="key" size={11} />
                          {formatAcceptedOptions(q.acceptedOptions, q.answer)}
                        </span>
                      )}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDiagOpen(true)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                          title="Edit question in diagnostics"
                        >
                          <Icon name="edit" size={13} /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteQuestion(q.id)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                          title="Delete question"
                        >
                          <Icon name="trash" size={13} /> Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {visibleQuestions.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-sm text-slate-500">
                      No questions match your filters. Try clearing the search or topic selection.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-[11px] text-slate-500">
            Showing <strong className="text-slate-800 num">{visibleQuestions.length}</strong> of{' '}
            <strong className="text-slate-800 num">{questions.length}</strong> questions
          </div>
        </div>
      )}

      <ParseDiagnosticsModal
        isOpen={diagOpen}
        onClose={() => setDiagOpen(false)}
        rows={questions}
        passages={passages}
        stats={diagnostics}
        onUpdateRow={onUpdateQuestion}
      />
    </div>
  );
}
