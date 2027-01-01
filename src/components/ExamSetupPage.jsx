import React, { useEffect, useMemo, useState } from 'react';
import {
  EXAM_PRESETS,
  getExamPreset,
  normalizeExamConfig,
  getDefaultDurationMinutes,
  formatMarks,
  hasNegativeMarking,
} from '../lib/examConfig.js';
import Icon from './Icons.jsx';
import { PageHeader, StatCard, AlertBanner } from './ui.jsx';

export default function ExamSetupPage({
  examConfig,
  questionCount = 0,
  onSave,
  onStartTest,
  onGoToUpload,
}) {
  const [draft, setDraft] = useState(() => normalizeExamConfig(examConfig));
  const [savedAt, setSavedAt] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(normalizeExamConfig(examConfig));
  }, [examConfig]);

  const preset = getExamPreset(draft.presetId);
  const isCustom = draft.presetId === 'custom';

  const normalizedDraft = useMemo(() => normalizeExamConfig(draft), [draft]);
  const previewDuration = useMemo(
    () => getDefaultDurationMinutes(normalizedDraft, Math.max(questionCount, 1)),
    [normalizedDraft, questionCount]
  );

  function applyPreset(presetId) {
    const p = getExamPreset(presetId);
    setDraft(
      normalizeExamConfig({
        ...p,
        presetId: p.id,
      })
    );
    setSavedAt(null);
  }

  function updateField(field, value) {
    setDraft((prev) => ({ ...prev, [field]: value }));
    setSavedAt(null);
  }

  async function handleSave(goToTest = false) {
    const clean = normalizeExamConfig(draft);
    setDraft(clean);
    setSaving(true);
    try {
      if (onSave) await onSave(clean);
      setSavedAt(new Date());
      if (goToTest && onStartTest) onStartTest();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Exam Profile"
        icon="sliders"
        title="Exam Setup"
        subtitle="Pick a preset or define your own exam pattern. Works with any PDF question paper — UGC NET, UPSC, SSC, GATE, NEET, JEE, university exams or a custom test."
        actions={
          <button type="button" onClick={() => handleSave(false)} disabled={saving} className="btn btn-primary btn-sm">
            <Icon name="save" size={14} /> {saving ? 'Saving…' : 'Save Settings'}
          </button>
        }
      />

      {savedAt && (
        <div className="mb-4 animate-fade-up">
          <AlertBanner tone="emerald" title="Exam settings saved">
            Saved to database / local storage at {savedAt.toLocaleTimeString()}. This exam profile now drives uploads, diagnostics, the live CBT interface, scoring and result reports.
          </AlertBanner>
        </div>
      )}

      {/* Preset picker */}
      <div className="card mb-5 overflow-hidden animate-fade-up stagger-1">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-gradient-to-r from-[#f8fbff] to-white px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0b1f3a] text-amber-400">
              <Icon name="layers" size={16} />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">1. Choose an Exam Preset</h2>
              <p className="text-[11px] text-slate-500">Presets set default timing, marking and section layout — you can fine-tune everything below.</p>
            </div>
          </div>
          <span className="badge badge-info">{preset.name}</span>
        </div>

        <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {EXAM_PRESETS.map((p) => {
            const active = draft.presetId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className={`group relative flex flex-col items-start gap-1.5 rounded-[12px] border p-3.5 text-left transition-all ${
                  active
                    ? 'border-[#0b1f3a] bg-[#0b1f3a] text-white shadow-md'
                    : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-blue-50/40'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className={`text-xs font-bold uppercase tracking-wide ${active ? 'text-amber-300' : 'text-blue-700'}`}>
                    {p.brand}
                  </span>
                  {active && <Icon name="checkCircle" size={15} className="text-emerald-400" />}
                </div>
                <span className="text-sm font-bold leading-tight">{p.name}</span>
                <span className={`text-[11px] ${active ? 'text-slate-300' : 'text-slate-500'}`}>{p.badge}</span>
                <span className={`mt-1 text-[10px] font-medium ${active ? 'text-slate-400' : 'text-slate-400'}`}>
                  +{formatMarks(p.marksCorrect)} / {p.marksWrong < 0 ? formatMarks(p.marksWrong) : '0'} · {p.durationMinutes} min
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Customization form */}
      <div className="card mb-5 p-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px]">
            <label className="label" htmlFor="workspace-id">Workspace (separate bank/history/config)</label>
            <input id="workspace-id" className="input" defaultValue={workspaceId} placeholder="default" onBlur={(e) => {
              const v = (e.target.value || 'default').trim().replace(/[^a-zA-Z0-9_-]/g,'').slice(0,60) || 'default';
              e.target.value = v;
            }} />
            <p className="helper">Use different workspace IDs for different exams (e.g. ugc-net, ssc).</p>
          </div>
          <button type="button" className="btn-secondary" onClick={() => {
            const el = document.getElementById('workspace-id');
            const v = (el?.value || 'default').trim().replace(/[^a-zA-Z0-9_-]/g,'').slice(0,60) || 'default';
            onSwitchWorkspace?.(v);
          }}>Switch Workspace</button>
          <span className="text-xs text-slate-500">Current: <strong className="text-slate-700">{workspaceId}</strong></span>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.25fr_0.85fr] animate-fade-up stagger-2">
        <form
          className="card overflow-hidden"
          onSubmit={(e) => {
            e.preventDefault();
            handleSave(false);
          }}
        >
          <div className="flex items-center gap-2.5 border-b border-slate-100 bg-gradient-to-r from-[#f8fbff] to-white px-6 py-4">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0b1f3a] text-amber-400">
              <Icon name="edit" size={16} />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">2. Customize Exam Details</h2>
              <p className="text-[11px] text-slate-500">
                {isCustom ? 'Design your own complete exam pattern.' : `Based on “${preset.name}” — edit any field to adapt it.`}
              </p>
            </div>
          </div>

          <div className="space-y-5 p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="exam-name" className="label">Exam Name</label>
                <input
                  id="exam-name"
                  type="text"
                  maxLength={60}
                  value={draft.name}
                  onChange={(e) => updateField('name', e.target.value)}
                  placeholder="e.g. General Exam, Bank PO, Semester 5"
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="exam-brand" className="label">Logo / Badge Text</label>
                <input
                  id="exam-brand"
                  type="text"
                  maxLength={4}
                  value={draft.brand}
                  onChange={(e) => updateField('brand', e.target.value.toUpperCase())}
                  placeholder="e.g. EXAM, NTA, UPSC"
                  className="input uppercase"
                />
                <p className="hint mt-1">Up to 4 characters shown on the CBT logo mark.</p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="exam-title" className="label">Header Title</label>
                <input
                  id="exam-title"
                  type="text"
                  maxLength={80}
                  value={draft.title}
                  onChange={(e) => updateField('title', e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="exam-subtitle" className="label">Subtitle</label>
                <input
                  id="exam-subtitle"
                  type="text"
                  maxLength={100}
                  value={draft.subtitle}
                  onChange={(e) => updateField('subtitle', e.target.value)}
                  className="input"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="exam-target" className="label">Target Questions</label>
                <input
                  id="exam-target"
                  type="number"
                  min={1}
                  max={1000}
                  value={draft.targetQuestions}
                  onChange={(e) => updateField('targetQuestions', e.target.value)}
                  className="input num"
                />
                <p className="hint mt-1">Used for diagnostics &amp; progress.</p>
              </div>
              <div>
                <label htmlFor="exam-duration" className="label">Full Duration (min)</label>
                <input
                  id="exam-duration"
                  type="number"
                  min={1}
                  max={600}
                  value={draft.durationMinutes}
                  onChange={(e) => updateField('durationMinutes', e.target.value)}
                  className="input num"
                />
                <p className="hint mt-1">For {draft.targetQuestions} questions.</p>
              </div>
              <div>
                <label htmlFor="exam-correct" className="label">Marks per Correct</label>
                <input
                  id="exam-correct"
                  type="number"
                  step="0.25"
                  min={0.25}
                  max={20}
                  value={draft.marksCorrect}
                  onChange={(e) => updateField('marksCorrect', e.target.value)}
                  className="input num"
                />
                <p className="hint mt-1">e.g. 2, 4, 1</p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="exam-wrong" className="label">Marks per Wrong</label>
                <input
                  id="exam-wrong"
                  type="number"
                  step="0.01"
                  min={-20}
                  max={0}
                  value={draft.marksWrong}
                  onChange={(e) => updateField('marksWrong', e.target.value)}
                  className="input num"
                />
                <p className="hint mt-1">Use 0 for no negative marking (e.g. −0.66 for UPSC/GATE, −0.5 for SSC, −1 for NEET/JEE).</p>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="exam-preset" className="label">Base Preset</label>
                <select
                  id="exam-preset"
                  value={draft.presetId}
                  onChange={(e) => applyPreset(e.target.value)}
                  className="select"
                >
                  {EXAM_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} — {p.badge}</option>
                  ))}
                </select>
                <p className="hint mt-1">Switching preset resets the fields above to that exam's defaults.</p>
              </div>
            </div>

            {hasNegativeMarking(normalizedDraft) && (
              <div className="rounded-[10px] border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-900">
                <Icon name="info" size={13} className="mr-1 inline text-amber-600" />
                Negative marking is enabled: each wrong answer deducts <strong>{formatMarks(Math.abs(Number(normalizedDraft.marksWrong)))}</strong> mark(s).
                Unattempted and key-pending questions score 0.
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <button type="button" onClick={() => handleSave(false)} disabled={saving} className="btn btn-secondary">
                <Icon name="save" size={15} /> {saving ? 'Saving…' : 'Save Settings'}
              </button>
              <button type="button" onClick={() => handleSave(true)} disabled={saving} className="btn btn-primary">
                <Icon name="play" size={15} /> Save &amp; Start Test <Icon name="arrowRight" size={14} />
              </button>
            </div>
          </div>
        </form>

        {/* Live preview */}
        <div className="space-y-4">
          <div className="relative overflow-hidden rounded-[14px] bg-gradient-to-br from-[#0b1f3a] via-[#102947] to-[#163356] p-6 text-white shadow-md">
            <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-blue-500/10 blur-2xl" />
            <div className="relative">
              <div className="flex items-center gap-2 text-amber-300">
                <Icon name="eye" size={16} />
                <span className="eyebrow">Live Preview</span>
              </div>
              <div className="mt-4 flex items-center gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-[10px] bg-white text-[10px] font-extrabold leading-[1.15] text-[#0b1f3a]">
                  <span>{normalizedDraft.brand.slice(0, 4)}</span>
                  <span className="text-[#d97706]">CBT</span>
                </span>
                <div className="min-w-0">
                  <h3 className="truncate text-base font-bold tracking-tight">{normalizedDraft.title}</h3>
                  <p className="truncate text-[11px] text-slate-300">{normalizedDraft.subtitle}</p>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-[10px] border border-white/10 bg-white/8 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-300">Target Questions</p>
                  <p className="num mt-1 text-xl font-bold">{normalizedDraft.targetQuestions}</p>
                </div>
                <div className="rounded-[10px] border border-white/10 bg-white/8 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-300">Full Duration</p>
                  <p className="num mt-1 text-xl font-bold">
                    {normalizedDraft.durationMinutes} <span className="text-xs font-medium text-slate-300">min</span>
                  </p>
                </div>
              </div>

              <div className="mt-5 space-y-2 border-t border-white/10 pt-4 text-xs text-slate-300">
                <div className="flex items-center justify-between">
                  <span>Marking scheme</span>
                  <span className="font-semibold text-emerald-300">
                    +{formatMarks(normalizedDraft.marksCorrect)} /{' '}
                    {Number(normalizedDraft.marksWrong) < 0 ? formatMarks(normalizedDraft.marksWrong) : '0'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Bank questions</span>
                  <span className="num font-semibold text-white">{questionCount}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Suggested test timer</span>
                  <span className="num font-semibold text-white">
                    {questionCount > 0
                      ? `${previewDuration} min for ${questionCount} Q${questionCount === 1 ? '' : 's'}`
                      : `${normalizedDraft.durationMinutes} min`}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="card p-4">
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
              <Icon name="info" size={14} className="text-blue-600" /> Sections
            </p>
            {normalizedDraft.sections?.length > 0 ? (
              <ul className="mt-3 space-y-2 text-xs text-slate-600">
                {normalizedDraft.sections.map((s) => (
                  <li key={s.key} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                    <span className="font-semibold text-slate-700">{s.label}</span>
                    <span className="num text-[11px] text-slate-500">Q.{s.from}–{s.to}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs leading-relaxed text-slate-500">
                No fixed paper split — questions are shown as one <strong>All Questions</strong> set, and any <strong>topic</strong> tags in the bank can be used as section filters during the test.
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              <button type="button" onClick={onGoToUpload} className="btn btn-secondary btn-sm">
                <Icon name="upload" size={14} /> Import PDFs
              </button>
              {questionCount > 0 && (
                <button type="button" onClick={() => handleSave(true)} className="btn btn-primary btn-sm">
                  <Icon name="play" size={14} /> Start Test
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
