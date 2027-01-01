/**
 * Exam Simulator configuration & presets.
 * The app works with ANY question paper (UGC NET, UPSC, SSC, GATE, NEET, JEE,
 * university exams, custom sets) while keeping UGC NET as a built-in preset.
 */

export const EXAM_PRESETS = [
  {
    id: 'general',
    name: 'Universal Mock Test',
    badge: 'Any exam',
    brand: 'EXAM',
    title: 'MockSetu Exam Simulator',
    subtitle: 'Any subject · any question paper',
    targetQuestions: 100,
    durationMinutes: 120,
    marksCorrect: 2,
    marksWrong: 0,
    sections: [],
  },
  {
    id: 'ugcnet',
    name: 'UGC NET',
    badge: '150 Qs · 3 hrs',
    brand: 'NTA',
    title: 'UGC NET · Mock CBT',
    subtitle: 'Paper 1 + Paper 2',
    targetQuestions: 150,
    durationMinutes: 180,
    marksCorrect: 2,
    marksWrong: 0,
    sections: [
      { key: 'PAPER_1', label: 'Paper 1 · General', from: 1, to: 50 },
      { key: 'PAPER_2', label: 'Paper 2 · Subject', from: 51, to: 150 },
    ],
  },
  {
    id: 'upsc',
    name: 'UPSC Prelims',
    badge: '100 Qs · 2 hrs',
    brand: 'UPSC',
    title: 'UPSC Civil Services Prelims',
    subtitle: 'General Studies Paper I',
    targetQuestions: 100,
    durationMinutes: 120,
    marksCorrect: 2,
    marksWrong: -0.66,
    sections: [],
  },
  {
    id: 'ssc',
    name: 'SSC CGL',
    badge: '100 Qs · 1 hr',
    brand: 'SSC',
    title: 'SSC CGL Tier I',
    subtitle: 'General Aptitude Mock Test',
    targetQuestions: 100,
    durationMinutes: 60,
    marksCorrect: 2,
    marksWrong: -0.5,
    sections: [],
  },
  {
    id: 'gate',
    name: 'GATE',
    badge: '65 Qs · 3 hrs',
    brand: 'GATE',
    title: 'GATE Mock Test',
    subtitle: 'Engineering Aptitude & Subject',
    targetQuestions: 65,
    durationMinutes: 180,
    marksCorrect: 2,
    marksWrong: -0.66,
    sections: [],
  },
  {
    id: 'neet',
    name: 'NEET UG',
    badge: '200 Qs · 3 hrs',
    brand: 'NEET',
    title: 'NEET UG Mock Test',
    subtitle: 'Physics · Chemistry · Biology',
    targetQuestions: 200,
    durationMinutes: 180,
    marksCorrect: 4,
    marksWrong: -1,
    sections: [],
  },
  {
    id: 'jee',
    name: 'JEE Main',
    badge: '90 Qs · 3 hrs',
    brand: 'JEE',
    title: 'JEE Main Mock Test',
    subtitle: 'PCM CBT Simulator',
    targetQuestions: 90,
    durationMinutes: 180,
    marksCorrect: 4,
    marksWrong: -1,
    sections: [],
  },
  {
    id: 'custom',
    name: 'Custom Exam',
    badge: 'Your own pattern',
    brand: 'CBT',
    title: 'Custom Exam Simulator',
    subtitle: 'Define your own name, timing & marking',
    targetQuestions: 100,
    durationMinutes: 60,
    marksCorrect: 1,
    marksWrong: 0,
    sections: [],
  },
];

export const DEFAULT_EXAM_CONFIG = {
  ...EXAM_PRESETS[0],
  presetId: 'general',
  sections: [],
};

export function getExamPreset(presetId) {
  return (
    EXAM_PRESETS.find((p) => p.id === presetId) ||
    EXAM_PRESETS.find((p) => p.id === 'general') ||
    EXAM_PRESETS[0]
  );
}

export function getPresetConfig(presetId, base = {}) {
  const preset = getExamPreset(presetId);
  if (presetId === 'custom' && base && base.presetId === 'custom') {
    return normalizeExamConfig({ ...base, presetId: 'custom' });
  }
  return normalizeExamConfig({ ...preset, presetId: preset.id });
}

export function normalizeExamConfig(raw = {}) {
  const preset = getExamPreset(raw.presetId || raw.id || 'general');
  const num = (v, fallback, min, max) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const str = (v, fallback, maxLen) =>
    String(v ?? fallback ?? '').trim().slice(0, maxLen) || String(fallback ?? '');

  const cleanSections = Array.isArray(raw.sections)
    ? raw.sections
        .map((s, idx) => ({
          key: String(s?.key || `SECTION_${idx + 1}`).toUpperCase(),
          label: String(s?.label || `Section ${idx + 1}`).slice(0, 60),
          from: Math.max(1, Math.round(Number(s?.from) || 1)),
          to: Math.max(1, Math.round(Number(s?.to) || 1)),
        }))
        .filter((s) => s.to >= s.from)
    : null;

  return {
    presetId: raw.presetId && EXAM_PRESETS.some((p) => p.id === raw.presetId) ? raw.presetId : preset.id,
    name: str(raw.name, preset.name, 60),
    brand: str(raw.brand, preset.brand, 10).toUpperCase(),
    title: str(raw.title, preset.title, 80),
    subtitle: str(raw.subtitle, preset.subtitle, 100),
    targetQuestions: Math.round(num(raw.targetQuestions, preset.targetQuestions, 1, 1000)),
    durationMinutes: Math.round(num(raw.durationMinutes, preset.durationMinutes, 1, 600)),
    marksCorrect: num(raw.marksCorrect, preset.marksCorrect, 0.25, 20),
    marksWrong: num(raw.marksWrong, preset.marksWrong, -20, 0),
    sections: cleanSections ?? (preset.sections || []),
  };
}

/**
 * Derive display sections for the current exam + question bank.
 * Preset sections (e.g. UGC NET Paper 1 / Paper 2) are used when defined;
 * otherwise a single "All Questions" section is returned (never hides questions).
 */
export function getExamSections(config = DEFAULT_EXAM_CONFIG, questions = []) {
  const cfg = normalizeExamConfig(config);
  const list = Array.isArray(questions) ? questions : [];
  const maxQNo = Math.max(
    cfg.targetQuestions,
    ...list.map((q) => Number(q.questionNumber) || 0),
    1
  );
  const defined = (cfg.sections || []).filter((s) => Number(s.to) >= Number(s.from));
  if (defined.length > 0) {
    return defined.map((s, idx) => ({
      key: s.key || `SECTION_${idx + 1}`,
      label: s.label || `Section ${idx + 1}`,
      from: Number(s.from) || 1,
      to: Number(s.to) || maxQNo,
      count: list.filter((q) => questionBelongsToSection(q, s)).length,
    }));
  }
  return [
    {
      key: 'ALL',
      label: 'All Questions',
      from: 1,
      to: maxQNo,
      count: list.length,
    },
  ];
}

export function questionBelongsToSection(question, section) {
  if (!section) return true;
  if (question?.section) return String(question.section).toUpperCase() === String(section.key).toUpperCase();
  const qNo = Number(question?.questionNumber) || 1;
  return qNo >= Number(section.from) && qNo <= Number(section.to);
}

export function getSectionKeyForQuestion(questionNumber, sections) {
  const qNo = typeof questionNumber === 'object' ? Number(questionNumber?.questionNumber) || 1 : Number(questionNumber) || 1;
  const match = (sections || []).find((s) => qNo >= Number(s.from) && qNo <= Number(s.to));
  return match ? match.key : sections?.[0]?.key || 'ALL';
}

export function getSectionLabel(sections, key) {
  if (!key || key === 'ALL') return 'All Questions';
  return (sections || []).find((s) => s.key === key)?.label || key;
}

/**
 * Scale the preset's full duration to the number of questions actually selected.
 * e.g. UGC NET 180 min / 150 Qs => 14 selected Qs = ~17 min.
 */
export function getDefaultDurationMinutes(config = DEFAULT_EXAM_CONFIG, questionCount = 0) {
  const cfg = normalizeExamConfig(config);
  const count = Math.max(1, Number(questionCount) || 0);
  const ratio = Math.min(1, count / Math.max(1, cfg.targetQuestions));
  return Math.max(1, Math.round(cfg.durationMinutes * ratio));
}

export function hasNegativeMarking(config = DEFAULT_EXAM_CONFIG) {
  return Number(config?.marksWrong || 0) < 0;
}

export function formatMarks(value) {
  const n = Number(value) || 0;
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

export function getMarkingLabel(config = DEFAULT_EXAM_CONFIG) {
  const correct = formatMarks(config?.marksCorrect ?? 2);
  const wrong = Number(config?.marksWrong || 0);
  return `+${correct} / ${wrong === 0 ? '0' : formatMarks(wrong)}`;
}

export function getPresetSummary(presetId) {
  return getExamPreset(presetId)?.badge || '';
}
