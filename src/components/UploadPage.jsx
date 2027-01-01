import React, { useState, useRef } from 'react';
import {
  parseQuestionPaper,
  parseAnswerKey,
  mergeQuestionsAndKey,
} from '../lib/pdfParser.js';
import { EXAM_PRESETS, getPresetConfig, normalizeExamConfig, formatMarks } from '../lib/examConfig.js';
import Icon from './Icons.jsx';
import { AlertBanner, Dropzone, PageHeader, ProgressBar, ToggleCard } from './ui.jsx';

const STEPS = [
  { icon: 'upload', title: 'Upload PDFs', desc: 'Question paper + optional key' },
  { icon: 'sliders', title: 'Verify', desc: 'Review extracted questions' },
  { icon: 'play', title: 'Start Test', desc: 'Timed CBT simulator' },
];

export default function UploadPage({ onParsed, examConfig, onSaveExamConfig, onGoToSetup, existingPreviewCount = 0 }) {
  const [paperFile, setPaperFile] = useState(null);
  const [keyFile, setKeyFile] = useState(null);
  const [enableOcr, setEnableOcr] = useState(true);
  const [ocrLanguage, setOcrLanguage] = useState('eng');
  const [startPage, setStartPage] = useState('');
  const [endPage, setEndPage] = useState('');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [examName, setExamName] = useState(() => normalizeExamConfig(examConfig).name);
  const abortControllerRef = useRef(null);
  const cfg = normalizeExamConfig(examConfig);

  async function handlePresetChange(e) {
    const presetId = e.target.value;
    const next = getPresetConfig(presetId, cfg);
    setExamName(next.name);
    if (onSaveExamConfig) await onSaveExamConfig(next);
  }

  async function handleExamNameBlur() {
    const clean = normalizeExamConfig({ ...cfg, name: examName || cfg.name });
    setExamName(clean.name);
    if (onSaveExamConfig) await onSaveExamConfig(clean);
  }

  function handleCancel() {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  }

  async function handleJsonImport(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const questions = Array.isArray(json.questions) ? json.questions : [];
      if (questions.length === 0) {
        setError('JSON file does not contain a non-empty "questions" array.');
        return;
      }
      const passages = json.passages && typeof json.passages === 'object' ? json.passages : {};
      const answerKeys = json.answerKeys || { byQuestionId: {}, byQuestionNo: {} };
      const meta = json.meta || {};
      const merged = mergeQuestionsAndKey(questions, answerKeys, meta, passages);
      onParsed(merged.rows, merged.stats, merged.passages);
    } catch (err) {
      setError(`Failed to import JSON: ${err?.message || 'Invalid JSON format'}`);
    }
  }

  async function handleParse(e) {
    e.preventDefault();
    setError('');
    setProgress(null);

    if (!paperFile) {
      setError('Please select the PYQ paper PDF. An answer key is optional; unmatched items will be marked Key Pending.');
      return;
    }

    const parsedStart = startPage.trim() ? parseInt(startPage, 10) : null;
    const parsedEnd = endPage.trim() ? parseInt(endPage, 10) : null;

    if (
      (parsedStart !== null && (Number.isNaN(parsedStart) || parsedStart < 1)) ||
      (parsedEnd !== null && (Number.isNaN(parsedEnd) || parsedEnd < 1))
    ) {
      setError('Page range values must be positive numbers.');
      return;
    }
    if (parsedStart !== null && parsedEnd !== null && parsedEnd < parsedStart) {
      setError('End page must be greater than or equal to start page.');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setLoading(true);

    try {
      const paperResult = await parseQuestionPaper(paperFile, {
        enableOcr,
        startPage: parsedStart,
        endPage: parsedEnd,
        onProgress: setProgress,
        signal: controller.signal,
      });

      const answerKeyData = keyFile
        ? await parseAnswerKey(keyFile, {
            enableOcr,
            onProgress: setProgress,
            signal: controller.signal,
          })
        : { byQuestionId: {}, byQuestionNo: {}, pagesParsed: 0, lowDensityPages: [] };

      if (paperResult.questions.length === 0) {
        setError(
          enableOcr
            ? 'No questions were detected in the paper PDF even after OCR. Check the file, page range, or use the Python PyMuPDF fallback script.'
            : 'No questions were detected in the paper PDF. Check that it contains selectable text (or enable OCR fallback below).'
        );
        return;
      }

      const merged = mergeQuestionsAndKey(
        paperResult.questions,
        answerKeyData,
        paperResult.meta,
        paperResult.passages
      );
      onParsed(merged.rows, merged.stats, merged.passages);
    } catch (err) {
      if (err?.name === 'AbortError') {
        setError('PDF parsing was cancelled.');
      } else {
        console.error('PDF parse error:', err);
        setError(
          `Failed to parse PDFs: ${err?.message || 'Unknown error'}. Make sure both files are valid PDFs.`
        );
      }
    } finally {
      abortControllerRef.current = null;
      setLoading(false);
      setProgress(null);
    }
  }

  const progressPct =
    progress && progress.totalPages > 0
      ? Math.round((progress.currentPage / progress.totalPages) * 100)
      : 0;

  const formatSecs = (ms) => {
    if (ms === null || ms === undefined) return '';
    const s = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
  };

  return (
    <div className="page">

      <div className="card mb-5 overflow-hidden animate-fade-up">
        <div className="flex items-center gap-2.5 border-b border-slate-100 bg-gradient-to-r from-[#f8fbff] to-white px-5 py-3.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0b1f3a] text-amber-400">
            <Icon name="sliders" size={16} />
          </span>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Before you upload: Exam details</h2>
            <p className="text-[11px] text-slate-500">Choose the exam preset/name so test settings match your paper.</p>
          </div>
        </div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <div>
            <label htmlFor="upload-exam-preset" className="label">Exam preset</label>
            <select id="upload-exam-preset" value={cfg.presetId || 'general'} onChange={handlePresetChange} className="select" disabled={loading}>
              {EXAM_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>{p.name} - {p.badge}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="upload-exam-name" className="label">Exam / paper name</label>
            <input id="upload-exam-name" type="text" value={examName} onChange={(e) => setExamName(e.target.value)} onBlur={handleExamNameBlur} disabled={loading} className="input" placeholder="e.g. My Mock Test" />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3 text-[11px] text-slate-500">
          <span>Marking: <strong className="text-slate-700">+{formatMarks(cfg.marksCorrect)} / {Number(cfg.marksWrong) < 0 ? formatMarks(cfg.marksWrong) : '0'}</strong> · Duration: <strong className="text-slate-700">{cfg.durationMinutes} min</strong></span>
          <button type="button" onClick={onGoToSetup} className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline">
            <Icon name="sliders" size={12} /> Full exam setup
          </button>
        </div>
      </div>

      {/* Workflow strip */}
      <div className="mb-6 grid gap-3 sm:grid-cols-3 animate-fade-up stagger-1">
        {STEPS.map((step, idx) => (
          <div key={step.title} className="card card-hover flex items-center gap-3 p-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#eff4fb] text-[#1e436f]">
              <Icon name={step.icon} size={19} />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-blue-600">Step 0{idx + 1}</p>
              <p className="truncate text-[13px] font-bold text-slate-900">{step.title}</p>
              <p className="truncate text-[11px] text-slate-500">{step.desc}</p>
            </div>
          </div>
        ))}
      </div>

      <form onSubmit={handleParse} className="card overflow-hidden animate-fade-up stagger-2">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-gradient-to-r from-[#f8fbff] to-white px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0b1f3a] text-amber-400">
              <Icon name="layers" size={17} />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">PDF Extraction Setup</h2>
              <p className="text-[11px] text-slate-500">Files stay on your device — nothing is uploaded to a server</p>
            </div>
          </div>
          <span className="badge badge-info"><Icon name="shield" size={12} /> Browser-local</span>
        </div>

        <div className="p-6">
          <div className="grid gap-6 md:grid-cols-2">
            <Dropzone
              id="paper-pdf"
              label="1. Question Paper PDF"
              badge="Required"
              hint="Any exam paper (numbered questions with A–D options)"
              file={paperFile}
              accept="application/pdf,.pdf"
              disabled={loading}
              onChange={setPaperFile}
              icon="file"
            />
            <Dropzone
              id="key-pdf"
              label="2. Answer Key PDF"
              badge="Optional"
              hint="Matches by Question ID or question number"
              file={keyFile}
              accept="application/pdf,.pdf"
              disabled={loading}
              onChange={setKeyFile}
              icon="key"
            />
          </div>

          {/* Extraction options */}
          <div className="mt-6">
            <ToggleCard
              checked={enableOcr}
              onChange={setEnableOcr}
              disabled={loading}
              icon="sparkles"
              title="OCR for scanned PDFs"
              description="Enable for scanned/screenshot papers. Uses high-resolution OCR on low-text pages."
            />
            {enableOcr && (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-[12px] border border-slate-200 bg-slate-50/60 px-4 py-3">
                <span className="text-xs font-semibold text-slate-700">OCR language</span>
                <select value={ocrLanguage} onChange={(e) => setOcrLanguage(e.target.value)} disabled={loading} className="input w-auto py-1.5 text-xs">
                  <option value="eng">English (faster)</option>
                  <option value="eng+hin">English + Hindi (slower)</option>
                </select>
                <span className="text-[11px] text-slate-500">Use English+Hindi for bilingual/Hindi papers.</span>
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-3 rounded-[12px] border border-slate-200 bg-slate-50/60 px-4 py-3">
              <span className="text-xs font-semibold text-slate-700">Page range (optional)</span>
              <input
                type="number"
                min={1}
                aria-label="From page"
                placeholder="From"
                disabled={loading}
                value={startPage}
                onChange={(e) => setStartPage(e.target.value)}
                className="input w-20 py-1.5 text-xs num"
              />
              <span className="text-xs font-medium text-slate-400">to</span>
              <input
                type="number"
                min={1}
                aria-label="To page"
                placeholder="To"
                disabled={loading}
                value={endPage}
                onChange={(e) => setEndPage(e.target.value)}
                className="input w-20 py-1.5 text-xs num"
              />
              <span className="text-[11px] text-slate-500 sm:ml-auto">For big scanned PDFs, parse in small batches (e.g. 1–10).</span>
            
            </div>
            {existingPreviewCount > 0 && (
              <label className="mt-3 flex items-start gap-3 rounded-[12px] border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-sm text-slate-700">
                <input type="checkbox" className="mt-0.5" checked={appendToPreview} onChange={(e) => setAppendToPreview(e.target.checked)} disabled={loading} />
                <span>
                  <span className="font-semibold text-emerald-800">Append this batch to current preview</span>
                  <span className="block text-[11px] text-slate-600">Current preview has {existingPreviewCount} questions. Use this for large PDFs (e.g. parse 1-10, then 11-20).</span>
                </span>
              </label>
            )}
          </div>

          {loading && progress && (
            <div className="mt-6 rounded-[12px] border border-blue-200 bg-blue-50/70 p-4 animate-pop-in">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-blue-900">
                <span className="flex items-center gap-2">
                  <Icon name="zap" size={15} className="animate-pulse text-blue-600" />
                  {progress.label}: Page {progress.currentPage} / {progress.totalPages}
                  {progress.usingOcr
                    ? ` — OCR (${progress.ocrWorkers || 1} worker${progress.ocrWorkers > 1 ? 's' : ''})`
                    : ' — Reading coordinates'}
                </span>
                <span className="num">
                  {progressPct}%{progress.etaMs ? ` • ETA ~${formatSecs(progress.etaMs)}` : ''}
                </span>
              </div>
              <ProgressBar value={progressPct} tone="blue" shimmer />
            </div>
          )}

          {error && (
            <div className="mt-6">
              <AlertBanner tone="rose" title="Could not process the files">{error}</AlertBanner>
            </div>
          )}

          <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <Icon name="info" size={14} className="text-slate-400" />
              An answer key is optional — missing keys become <strong className="text-amber-700">Key Pending</strong>.
            </p>
            <div className="flex items-center gap-2.5">
              {loading && (
                <button type="button" onClick={handleCancel} className="btn btn-secondary btn-sm">
                  <Icon name="x" size={14} /> Cancel
                </button>
              )}
              <button type="submit" disabled={loading || !paperFile} className="btn btn-primary btn-lg">
                <Icon name={loading ? 'sliders' : 'sparkles'} size={16} className={loading ? 'animate-spin' : ''} />
                {loading ? 'Parsing PDFs…' : 'Parse & Open Preview'}
                {!loading && <Icon name="arrowRight" size={15} />}
              </button>
            </div>
          </div>
        </div>
      </form>

    </div>
  );
}
