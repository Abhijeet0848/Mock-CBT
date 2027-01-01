import React, { useState, useMemo, useEffect } from 'react';
import { OPTION_KEYS, computeRowStatus, normalizeAcceptedOptions } from '../lib/pdfParser.js';
import Icon from './Icons.jsx';
import { SegmentedTabs, StatusPill } from './ui.jsx';

export default function ParseDiagnosticsModal({
  isOpen,
  onClose,
  rows,
  passages,
  stats,
  onUpdateRow,
}) {
  const [filter, setFilter] = useState('flagged'); // 'flagged' | 'all' | 'pending'
  const [editingId, setEditingId] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const diagnostics = useMemo(() => {
    const list = rows || [];
    const seen = new Set(list.map((r) => Number(r.questionNumber)));
    const target = Number(stats?.targetCount) || Math.max(...list.map((r) => Number(r.questionNumber) || 0), 0);
    const missing = [];
    if (target > 0) {
      for (let n = 1; n <= target; n++) {
        if (!seen.has(n)) missing.push(n);
      }
    }
    const shortOrFlagged = list.filter(
      (r) =>
        (r.text || '').trim().length < 20 || computeRowStatus(r) === 'needs_review'
    );
    const keyPending = list.filter(
      (r) => computeRowStatus(r) === 'answer_missing'
    );
    const matchedKeys = list.filter((r) => {
      const acc = normalizeAcceptedOptions(
        r.acceptedOptions && r.acceptedOptions.length > 0
          ? r.acceptedOptions
          : r.answer
      );
      return acc.length > 0 || r.dropped;
    }).length;

    return {
      totalParsed: list.length,
      matched: seen.size,
      matchedKeys,
      missing,
      shortOrFlagged,
      keyPending,
      passagesList: Object.values(passages || {}),
    };
  }, [rows, passages]);

  if (!isOpen) return null;

  const visibleRows =
    filter === 'flagged'
      ? diagnostics.shortOrFlagged
      : filter === 'pending'
      ? diagnostics.keyPending
      : rows || [];

  function toggleAcceptedOption(row, optNum) {
    const current = normalizeAcceptedOptions(
      row.acceptedOptions && row.acceptedOptions.length > 0
        ? row.acceptedOptions
        : row.answer
    );
    const next = current.includes(optNum)
      ? current.filter((n) => n !== optNum)
      : [...current, optNum].sort((a, b) => a - b);

    onUpdateRow(row.id, (r) => ({
      ...r,
      acceptedOptions: next,
      answer: next.length > 0 ? OPTION_KEYS[next[0] - 1] : '',
      dropped: false,
    }));
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#071426]/60 backdrop-blur-[3px]"
      role="dialog"
      aria-modal="true"
      aria-label="Parse Diagnostics"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="flex h-full w-full max-w-4xl flex-col bg-[#f7f9fc] shadow-2xl animate-slide-in-right">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-white/10 bg-gradient-to-r from-[#071426] via-[#0b1f3a] to-[#163356] px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-white/10 text-amber-400 ring-1 ring-white/15">
              <Icon name="sliders" size={20} />
            </span>
            <div>
              <h2 className="text-base font-bold tracking-tight">Parse Diagnostics</h2>
              <p className="text-[11px] text-slate-300">
                Verify extraction, low-density pages, missing question numbers, and fix stems inline
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
          >
            <Icon name="x" size={14} /> Close
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {/* Summary Metric Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Pages Parsed', value: stats?.pagesParsed ?? '—', sub: stats?.totalPdfPages ? `of ${stats.totalPdfPages} total` : 'PDF pages', icon: 'file', iconClass: 'text-blue-600' },
              { label: `Matched / ${stats?.targetCount || diagnostics.totalParsed || 0}`, value: `${diagnostics.matched}/${stats?.targetCount || diagnostics.totalParsed || 0}`, sub: `${diagnostics.matchedKeys} keys · QID ${stats?.matchedByQid || 0} · qNo ${stats?.matchedByQNo || 0}`, icon: 'checkCircle', iconClass: 'text-emerald-600' },
              { label: 'Key Pending', value: diagnostics.keyPending.length, sub: 'Awaiting official key', icon: 'clock', iconClass: 'text-amber-600' },
              { label: 'Short / Flagged', value: diagnostics.shortOrFlagged.length, sub: 'Needs manual check', icon: 'alertTriangle', iconClass: 'text-rose-600' },
            ].map((m) => (
              <div key={m.label} className="card p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="eyebrow text-slate-500">{m.label}</p>
                  <Icon name={m.icon} size={15} className={m.iconClass} />
                </div>
                <p className="num mt-1 text-xl font-bold text-slate-900">{m.value}</p>
                <p className="mt-0.5 text-[10px] leading-snug text-slate-500">{m.sub}</p>
              </div>
            ))}
          </div>

          {/* Low-text-density pages */}
          {stats?.lowDensityPages && stats.lowDensityPages.length > 0 && (
            <div className="mt-4 rounded-[12px] border border-amber-200 bg-amber-50/70 p-4">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-900">
                <Icon name="image" size={14} /> Low-Text-Density / Scanned Pages ({stats.lowDensityPages.length})
              </h3>
              <p className="mt-1 text-xs text-amber-800">
                Very little selectable text — likely scanned images, DI tables, or passages. Flagged rather than dropped.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {stats.lowDensityPages.slice(0, 24).map((lp) => (
                  <div key={lp.pageNumber} className="flex items-center gap-2 rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-xs text-slate-800">
                    <span className="font-bold">p.{lp.pageNumber}</span>
                    <span className="text-[11px] text-slate-500">
                      {lp.charCount} chars{lp.ocrApplied ? ' · OCR' : ''}
                    </span>
                    {lp.snapshotUrl && (
                      <img src={lp.snapshotUrl} alt={`Page ${lp.pageNumber}`} className="h-8 w-6 rounded border border-slate-200 object-cover" />
                    )}
                  </div>
                ))}
                {stats.lowDensityPages.length > 24 && (
                  <span className="px-2 py-1 text-xs font-semibold text-amber-800">
                    +{stats.lowDensityPages.length - 24} more
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Passages & Missing numbers */}
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {diagnostics.passagesList.length > 0 && (
              <div className="rounded-[12px] border border-blue-200 bg-blue-50/60 p-4">
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-blue-900">
                  <Icon name="bookOpen" size={14} /> Shared Comprehension Passages ({diagnostics.passagesList.length})
                </h3>
                <ul className="mt-2 space-y-1.5 text-xs text-blue-900">
                  {diagnostics.passagesList.map((p) => (
                    <li key={p.id} className="flex items-center gap-2">
                      <span className="badge badge-info text-[10px]">{p.title}</span>
                      <span>Q.{p.rangeStart}–{p.rangeEnd}{p.pageNumber ? ` · PDF p.${p.pageNumber}` : ''}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {diagnostics.missing.length > 0 && (
              <div className="rounded-[12px] border border-slate-200 bg-white p-4">
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
                  <Icon name="list" size={14} /> Missing Question Numbers ({diagnostics.missing.length})
                </h3>
                <p className="mt-2 font-mono text-xs leading-relaxed text-slate-600">
                  {diagnostics.missing.slice(0, 60).join(', ')}
                  {diagnostics.missing.length > 60 ? `, … (+${diagnostics.missing.length - 60} more)` : ''}
                </p>
              </div>
            )}
          </div>

          {/* Filter tabs */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <SegmentedTabs
              active={filter}
              onChange={setFilter}
              tabs={[
                { id: 'flagged', label: 'Short / Flagged', icon: 'alertTriangle', count: diagnostics.shortOrFlagged.length },
                { id: 'pending', label: 'Key Pending', icon: 'clock', count: diagnostics.keyPending.length },
                { id: 'all', label: 'All', icon: 'list', count: diagnostics.totalParsed },
              ]}
            />
            <span className="text-[11px] text-slate-500">Showing {visibleRows.length} rows</span>
          </div>

          {/* Inline Editor Rows */}
          <div className="mt-3 space-y-3">
            {visibleRows.length === 0 ? (
              <div className="rounded-[12px] border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
                <Icon name="checkCircle" size={24} className="mx-auto mb-2 text-emerald-500" />
                No questions in this filter bucket.
              </div>
            ) : (
              visibleRows.map((row) => {
                const isEditing = editingId === row.id;
                const accepted = normalizeAcceptedOptions(
                  row.acceptedOptions && row.acceptedOptions.length > 0
                    ? row.acceptedOptions
                    : row.answer
                );
                const status = computeRowStatus(row);

                return (
                  <div key={row.id} className="card overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-[#0b1f3a] px-2 py-0.5 text-xs font-bold text-white num">
                          Q.{row.questionNumber}
                        </span>
                        {row.questionId && (
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600">
                            {row.questionId}
                          </span>
                        )}
                        <StatusPill status={status} />
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingId(isEditing ? null : row.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-800 hover:underline"
                      >
                        <Icon name={isEditing ? 'chevronDown' : 'edit'} size={13} />
                        {isEditing ? 'Collapse Editor' : 'Inline Edit'}
                      </button>
                    </div>

                    {isEditing ? (
                      <div className="space-y-3 border-t border-slate-100 bg-slate-50/40 px-4 py-3.5">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="label text-[11px]">Question ID (optional)</label>
                            <input
                              type="text"
                              value={row.questionId || ''}
                              onChange={(e) =>
                                onUpdateRow(row.id, (r) => ({ ...r, questionId: e.target.value }))
                              }
                              className="input py-1.5 text-xs"
                            />
                          </div>
                          <div>
                            <label className="label text-[11px]">Topic</label>
                            <input
                              type="text"
                              value={row.topic || ''}
                              onChange={(e) =>
                                onUpdateRow(row.id, (r) => ({ ...r, topic: e.target.value }))
                              }
                              className="input py-1.5 text-xs"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="label text-[11px]">Question Stem</label>
                          <textarea
                            rows={3}
                            value={row.text}
                            onChange={(e) =>
                              onUpdateRow(row.id, (r) => ({ ...r, text: e.target.value }))
                            }
                            className="input py-1.5 text-xs leading-relaxed"
                          />
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                          {OPTION_KEYS.map((key, idx) => (
                            <div key={key}>
                              <label className="label text-[11px]">Option {idx + 1} ({key})</label>
                              <input
                                type="text"
                                value={row.options?.[key] || ''}
                                onChange={(e) =>
                                  onUpdateRow(row.id, (r) => ({
                                    ...r,
                                    options: { ...r.options, [key]: e.target.value },
                                  }))
                                }
                                className="input py-1.5 text-xs"
                              />
                            </div>
                          ))}
                        </div>

                        <div>
                          <span className="label text-[11px]">Accepted Key Option(s) — supports multi-option</span>
                          <div className="flex flex-wrap items-center gap-2">
                            {[1, 2, 3, 4].map((num) => (
                              <button
                                key={num}
                                type="button"
                                onClick={() => toggleAcceptedOption(row, num)}
                                className={`num inline-flex items-center gap-1 rounded-[8px] border px-2.5 py-1 text-xs font-bold transition-all ${
                                  accepted.includes(num)
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                                }`}
                              >
                                {num} ({OPTION_KEYS[num - 1]})
                              </button>
                            ))}
                            <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                              <input
                                type="checkbox"
                                checked={!!row.dropped}
                                onChange={(e) =>
                                  onUpdateRow(row.id, (r) => ({
                                    ...r,
                                    dropped: e.target.checked,
                                    acceptedOptions: e.target.checked
                                      ? [1, 2, 3, 4]
                                      : r.acceptedOptions,
                                  }))
                                }
                                className="h-3.5 w-3.5 accent-amber-500"
                              />
                              DROP (+2 all)
                            </label>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="border-t border-slate-100 px-4 py-2.5 text-xs leading-relaxed text-slate-700">
                        {row.text ? (
                          row.text.slice(0, 180) + (row.text.length > 180 ? '…' : '')
                        ) : (
                          <span className="italic text-rose-600">Empty stem</span>
                        )}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
