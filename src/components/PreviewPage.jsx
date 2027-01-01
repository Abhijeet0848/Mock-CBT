import React, { useState, useMemo } from 'react';
import {
  OPTION_KEYS,
  computeRowStatus,
  normalizeAcceptedOptions,
  formatAcceptedOptions,
} from '../lib/pdfParser.js';
import Icon from './Icons.jsx';
import ParseDiagnosticsModal from './ParseDiagnosticsModal.jsx';
import { PageHeader, SearchField, SegmentedTabs, StatCard, StatusPill } from './ui.jsx';

function ToggleKeyChip({ active, num, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`num flex h-7 w-7 items-center justify-center rounded-[7px] border text-xs font-bold transition-all ${
        active
          ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
          : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50'
      }`}
      title={`Option ${num} (${OPTION_KEYS[num - 1]})`}
    >
      {num}
    </button>
  );
}

export default function PreviewPage({
  initialRows,
  rawStats,
  passages,
  onSave,
  onCancel,
}) {
  const [rows, setRows] = useState(initialRows);
  const [defaultTopic, setDefaultTopic] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');

  const liveCounts = useMemo(() => {
    let ok = 0;
    let answerMissing = 0;
    let needsReview = 0;
    for (const row of rows) {
      const s = computeRowStatus(row);
      if (s === 'ok') ok++;
      else if (s === 'answer_missing') answerMissing++;
      else needsReview++;
    }
    return { ok, answerMissing, needsReview };
  }, [rows]);

  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      const status = computeRowStatus(row);
      if (filter === 'ok' && status !== 'ok') return false;
      if (filter === 'answer_missing' && status !== 'answer_missing') return false;
      if (filter === 'needs_review' && status !== 'needs_review') return false;
      if (!q) return true;
      return (
        String(row.questionNumber).includes(q) ||
        (row.questionId || '').toLowerCase().includes(q) ||
        (row.text || '').toLowerCase().includes(q) ||
        (row.topic || '').toLowerCase().includes(q) ||
        (row.options?.A || '').toLowerCase().includes(q) ||
        (row.options?.B || '').toLowerCase().includes(q) ||
        (row.options?.C || '').toLowerCase().includes(q) ||
        (row.options?.D || '').toLowerCase().includes(q)
      );
    });
  }, [rows, filter, query]);

  function updateRow(id, updater) {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const updated = updater(row);
        return { ...updated, status: computeRowStatus(updated) };
      })
    );
  }

  function deleteRow(id) {
    setRows((prev) => prev.filter((row) => row.id !== id));
  }

  function toggleAcceptedOption(row, optNum) {
    const current = normalizeAcceptedOptions(
      row.acceptedOptions && row.acceptedOptions.length > 0
        ? row.acceptedOptions
        : row.answer
    );
    const next = current.includes(optNum)
      ? current.filter((n) => n !== optNum)
      : [...current, optNum].sort((a, b) => a - b);

    updateRow(row.id, (r) => ({
      ...r,
      acceptedOptions: next,
      answer: next.length > 0 ? OPTION_KEYS[next[0] - 1] : '',
      dropped: false,
    }));
  }

  function handleSave(includePending = false) {
    const trimmedDefault = defaultTopic.trim() || 'General';
    const saveRows = rows
      .map((row) => ({ ...row, status: computeRowStatus(row) }))
      .filter((row) =>
        includePending ? row.status !== 'needs_review' : row.status === 'ok'
      )
      .map((row) => {
        const accepted = normalizeAcceptedOptions(
          row.acceptedOptions && row.acceptedOptions.length > 0
            ? row.acceptedOptions
            : row.answer
        );
        return {
          id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          questionNumber: row.questionNumber,
          questionId: row.questionId || '',
          paper: row.paper || (row.questionNumber >= 51 ? 2 : 1),
          passageId: row.passageId || null,
          text: row.text.trim(),
          options: {
            A: row.options.A.trim(),
            B: row.options.B.trim(),
            C: row.options.C.trim(),
            D: row.options.D.trim(),
          },
          optionIds: row.optionIds || [],
          questionImages: row.questionImages || [],
          isImageQuestion: !!row.isImageQuestion,
          answer: accepted.length > 0 ? OPTION_KEYS[accepted[0] - 1] : '',
          acceptedOptions: accepted,
          dropped: !!row.dropped,
          topic: row.topic.trim() || trimmedDefault,
        };
      });

    if (saveRows.length === 0) return;
    onSave(saveRows, passages, rawStats);
  }

  const truncated = (text, max = 90) =>
    text.length > max ? `${text.slice(0, max)}…` : text;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Step 02 · Verification"
        icon="list"
        title="Preview & Verify Questions"
        subtitle={`Detected ${rawStats.totalDetected} questions across ${rawStats.pagesParsed || 0} pages · ${rawStats.matchedAnswers} answers matched (QID: ${rawStats.matchedByQid || 0}, qNo: ${rawStats.matchedByQNo || 0}). Fix stems, options, keys, and topics inline before saving.`}
        actions={
          <>
            <button type="button" onClick={onCancel} className="btn btn-ghost btn-sm">
              <Icon name="arrowLeft" size={14} /> Back / Parse next batch
            </button>
            <button type="button" onClick={() => setDiagnosticsOpen(true)} className="btn btn-secondary btn-sm">
              <Icon name="sliders" size={14} /> Parse Diagnostics
            </button>
          </>
        }
      />

      {Array.isArray(rawStats?.missingQuestionNumbers) && rawStats.missingQuestionNumbers.length > 0 && (
        <div className="mb-4 rounded-[12px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="font-semibold">Missing question numbers ({rawStats.missingQuestionNumbers.length})</div>
          <div className="mt-1 text-xs text-amber-800 break-words">{rawStats.missingQuestionNumbers.slice(0, 60).join(', ')}{rawStats.missingQuestionNumbers.length > 60 ? ' ...' : ''}</div>
          <div className="mt-1 text-[11px] text-amber-700">Tip: go back and parse missing page ranges with “Append to current preview”.</div>
        </div>
      )}

      {/* Summary KPI strip */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4 animate-fade-up stagger-1">
        <StatCard label="Detected" value={rows.length} sub={`${rawStats.pagesParsed || 0} pages parsed`} icon="file" tone="blue" />
        <StatCard label="Ready (OK)" value={liveCounts.ok} sub="Matched & verified" icon="checkCircle" tone="emerald" />
        <StatCard label="Key Pending" value={liveCounts.answerMissing} sub="Answer key missing" icon="clock" tone="amber" />
        <StatCard label="Needs Review" value={liveCounts.needsReview} sub="Flagged by parser" icon="alertTriangle" tone="rose" />
      </div>

      {/* Sticky verification toolbar */}
      <div className="sticky top-[120px] z-20 mb-4 rounded-[14px] border border-[#dbe4f0] bg-white/95 p-3 shadow-sm backdrop-blur-md animate-fade-up stagger-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <SegmentedTabs
              active={filter}
              onChange={setFilter}
              tabs={[
                { id: 'all', label: 'All', count: rows.length },
                { id: 'ok', label: 'Ready', icon: 'checkCircle', count: liveCounts.ok },
                { id: 'answer_missing', label: 'Key Pending', icon: 'clock', count: liveCounts.answerMissing },
                { id: 'needs_review', label: 'Needs Review', icon: 'alertTriangle', count: liveCounts.needsReview },
              ]}
            />
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder="Search Q.no, text, topic…"
              className="w-full sm:w-56"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <label htmlFor="default-topic" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
                Default topic
              </label>
              <input
                id="default-topic"
                type="text"
                value={defaultTopic}
                onChange={(e) => setDefaultTopic(e.target.value)}
                placeholder="e.g. Algorithms"
                className="input w-36 py-1.5 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => handleSave(false)}
              disabled={liveCounts.ok === 0}
              className="btn btn-primary btn-sm"
            >
              <Icon name="save" size={14} /> Save OK ({liveCounts.ok})
            </button>
            {liveCounts.answerMissing > 0 && (
              <button type="button" onClick={() => handleSave(true)} className="btn btn-success btn-sm">
                <Icon name="checkCircle" size={14} /> Save + Pending ({liveCounts.ok + liveCounts.answerMissing})
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden animate-fade-up stagger-3">
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th className="whitespace-nowrap">Q.No / ID</th>
                <th className="min-w-[240px]">Question</th>
                <th className="min-w-[230px]">Options 1–4</th>
                <th className="min-w-[145px]">Accepted Key(s)</th>
                <th className="min-w-[125px]">Topic</th>
                <th className="whitespace-nowrap">Status</th>
                <th className="whitespace-nowrap text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRows.map((row) => {
                const status = computeRowStatus(row);
                const isExpanded = expandedId === row.id;
                const accepted = normalizeAcceptedOptions(
                  row.acceptedOptions && row.acceptedOptions.length > 0
                    ? row.acceptedOptions
                    : row.answer
                );

                return (
                  <tr key={row.id} className="align-top">
                    <td className="whitespace-nowrap">
                      <span className="inline-flex items-center rounded-md bg-[#0b1f3a] px-2 py-0.5 text-xs font-bold text-white num">
                        Q.{row.questionNumber}
                      </span>
                      <div className="mt-1 text-[10px] font-medium text-slate-500">
                        Paper {row.paper || (row.questionNumber >= 51 ? 2 : 1)}
                      </div>
                      {row.questionId && (
                        <div className="mt-0.5 font-mono text-[10px] text-blue-700">{row.questionId}</div>
                      )}
                    </td>

                    <td>
                      {isExpanded ? (
                        <textarea
                          rows={3}
                          value={row.text}
                          onChange={(e) =>
                            updateRow(row.id, (r) => ({ ...r, text: e.target.value }))
                          }
                          className="input w-full text-xs leading-relaxed"
                        />
                      ) : (
                        <div>
                          {row.questionImages && row.questionImages.length > 0 ? (
                            <img
                              src={row.questionImages[0]}
                              alt={`Q.${row.questionNumber}`}
                              className="mb-1 max-h-28 w-auto rounded-lg border border-slate-200 bg-white"
                            />
                          ) : (
                            <p className="leading-relaxed text-slate-800">
                              {truncated(row.text) || (
                                <span className="italic text-rose-600">Empty question</span>
                              )}
                            </p>
                          )}
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {row.passageId && (
                              <span className="badge badge-info text-[10px]">
                                <Icon name="bookOpen" size={11} /> Linked: {row.passageId}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandedId(row.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 hover:underline"
                            >
                              <Icon name="edit" size={11} /> Edit text
                            </button>
                          </div>
                        </div>
                      )}
                      {isExpanded && (
                        <button
                          type="button"
                          onClick={() => setExpandedId(null)}
                          className="mt-1.5 text-[11px] font-semibold text-slate-500 hover:text-slate-800 hover:underline"
                        >
                          Done editing
                        </button>
                      )}
                    </td>

                    <td>
                      <div className="space-y-1.5">
                        {OPTION_KEYS.map((key, idx) => (
                          <div key={key} className="flex items-center gap-1.5">
                            <span className="num w-5 shrink-0 text-[11px] font-bold text-slate-400">{idx + 1}.</span>
                            <input
                              type="text"
                              value={row.options[key] || ''}
                              placeholder={`Option ${idx + 1} (${key})`}
                              onChange={(e) =>
                                updateRow(row.id, (r) => ({
                                  ...r,
                                  options: { ...r.options, [key]: e.target.value },
                                }))
                              }
                              className="input px-2 py-0.5 text-xs"
                            />
                          </div>
                        ))}
                      </div>
                    </td>

                    <td>
                      <div className="flex flex-wrap gap-1.5">
                        {[1, 2, 3, 4].map((num) => (
                          <ToggleKeyChip
                            key={num}
                            num={num}
                            active={accepted.includes(num)}
                            onClick={() => toggleAcceptedOption(row, num)}
                          />
                        ))}
                      </div>
                      <p className={`mt-1.5 text-[10px] font-semibold ${row.dropped ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {row.dropped ? 'DROPPED (+2 all)' : formatAcceptedOptions(accepted, row.answer)}
                      </p>
                    </td>

                    <td>
                      <input
                        type="text"
                        value={row.topic}
                        placeholder={defaultTopic.trim() || 'General'}
                        onChange={(e) =>
                          updateRow(row.id, (r) => ({ ...r, topic: e.target.value }))
                        }
                        className="input px-2 py-1 text-xs"
                      />
                    </td>

                    <td className="whitespace-nowrap"><StatusPill status={status} /></td>

                    <td className="text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => deleteRow(row.id)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                        title="Remove row"
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {visibleRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-sm text-slate-500">
                    {rows.length === 0
                      ? 'All rows were removed. Go back to upload another PDF.'
                      : 'No questions match the current filter or search.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-[11px] text-slate-500">
          <span>Showing <strong className="text-slate-800 num">{visibleRows.length}</strong> of <strong className="text-slate-800 num">{rows.length}</strong> rows</span>
          <span className="flex items-center gap-3">
            {rawStats.passageCount > 0 && <span><Icon name="bookOpen" size={12} className="mr-1 inline text-blue-600" />{rawStats.passageCount} passages</span>}
            {rawStats.lowDensityPages?.length > 0 && <span><Icon name="image" size={12} className="mr-1 inline text-amber-600" />{rawStats.lowDensityPages.length} low-density pages</span>}
          </span>
        </div>
      </div>

      <ParseDiagnosticsModal
        isOpen={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
        rows={rows}
        passages={passages}
        stats={rawStats}
        onUpdateRow={updateRow}
      />
    </div>
  );
}
