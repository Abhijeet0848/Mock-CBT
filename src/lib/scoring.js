import {
  OPTION_KEYS,
  LETTER_TO_NUMBER,
  normalizeAcceptedOptions,
  formatAcceptedOptions,
} from './pdfParser.js';
import {
  DEFAULT_EXAM_CONFIG,
  normalizeExamConfig,
  getExamSections,
  formatMarks,
} from './examConfig.js';

export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Evaluate a single question against a candidate's chosen option ('A'..'D' or undefined).
 * Supports multi-option official keys stored as number[] (e.g. [1, 3]).
 * Returns: 'correct' | 'wrong' | 'unattempted' | 'key_pending'
 */
export function gradeQuestion(question, userAnswerLetter) {
  const accepted = normalizeAcceptedOptions(
    question.acceptedOptions && question.acceptedOptions.length > 0
      ? question.acceptedOptions
      : question.answer
  );

  // If question has no key yet and isn't dropped -> Key Pending bucket
  if (accepted.length === 0 && !question.dropped) {
    return 'key_pending';
  }

  // Dropped questions award full marks to everyone (per exam board rules)
  if (question.dropped) {
    return 'correct';
  }

  if (!userAnswerLetter) {
    return 'unattempted';
  }

  const userNum = LETTER_TO_NUMBER[String(userAnswerLetter).toUpperCase()];
  if (!userNum) return 'unattempted';

  return accepted.includes(userNum) ? 'correct' : 'wrong';
}

/**
 * Marks awarded for a graded outcome using the active exam's marking scheme.
 */
export function marksForOutcome(outcome, config = DEFAULT_EXAM_CONFIG) {
  const cfg = normalizeExamConfig(config);
  if (outcome === 'correct') return Number(cfg.marksCorrect) || 0;
  if (outcome === 'wrong') return Number(cfg.marksWrong) || 0;
  return 0;
}

function sectionForQuestion(question, sections) {
  const qNo = Number(question.questionNumber) || 1;
  if (question.section) {
    const byKey = sections.find(
      (s) => String(s.key).toUpperCase() === String(question.section).toUpperCase()
    );
    if (byKey) return byKey;
  }
  return (
    sections.find((s) => qNo >= Number(s.from) && qNo <= Number(s.to)) ||
    sections[0]
  );
}

/**
 * Compute a full exam score summary for the active exam configuration:
 * - Configurable marks per correct / wrong answer (negative marking supported)
 * - Per-section breakdown (e.g. UGC NET Paper 1 / Paper 2, or a single All Questions set)
 * - Key Pending bucket, topic-wise breakdown + focus areas
 */
export function computeExamScore(questions, answers, config = DEFAULT_EXAM_CONFIG) {
  const cfg = normalizeExamConfig(config);
  const marksCorrect = Number(cfg.marksCorrect) || 0;
  const marksWrong = Number(cfg.marksWrong) || 0;

  const sectionDefs = getExamSections(cfg, questions || []);
  const sectionBuckets = new Map(
    sectionDefs.map((s) => [
      s.key,
      {
        key: s.key,
        label: s.label,
        from: s.from,
        to: s.to,
        total: 0,
        maxMarks: 0,
        attempted: 0,
        correct: 0,
        wrong: 0,
        unattempted: 0,
        keyPending: 0,
        score: 0,
      },
    ])
  );

  let correct = 0;
  let wrong = 0;
  let unattempted = 0;
  let keyPending = 0;
  const topicMap = new Map();

  for (const q of questions || []) {
    const bucket = sectionBuckets.get(sectionForQuestion(q, sectionDefs).key);
    if (bucket) bucket.total++;

    const topic = q.topic || 'General';
    if (!topicMap.has(topic)) {
      topicMap.set(topic, {
        topic,
        total: 0,
        attempted: 0,
        correct: 0,
        wrong: 0,
        keyPending: 0,
        score: 0,
      });
    }
    const tBucket = topicMap.get(topic);
    tBucket.total++;

    const userAns = answers?.[q.id];
    const outcome = gradeQuestion(q, userAns);

    if (outcome === 'key_pending') {
      keyPending++;
      if (bucket) bucket.keyPending++;
      tBucket.keyPending++;
    } else if (outcome === 'unattempted') {
      unattempted++;
      if (bucket) bucket.unattempted++;
    } else if (outcome === 'correct') {
      correct++;
      if (bucket) {
        bucket.correct++;
        bucket.attempted++;
        bucket.score += marksCorrect;
      }
      tBucket.attempted++;
      tBucket.correct++;
      tBucket.score += marksCorrect;
    } else {
      wrong++;
      if (bucket) {
        bucket.wrong++;
        bucket.attempted++;
        bucket.score += marksWrong;
      }
      tBucket.attempted++;
      tBucket.wrong++;
      tBucket.score += marksWrong;
    }
  }

  const sections = Array.from(sectionBuckets.values()).map((s) => ({
    ...s,
    score: round2(s.score),
    maxMarks: round2(s.total * marksCorrect),
  }));

  const totalQuestions = (questions || []).length;
  const totalScore = round2(sections.reduce((sum, s) => sum + s.score, 0));
  const dynamicMaxMarks = round2(totalQuestions * marksCorrect);
  const percentage =
    dynamicMaxMarks > 0 ? Math.round((totalScore / dynamicMaxMarks) * 100) : 0;

  const topicRows = Array.from(topicMap.values()).map((entry) => ({
    ...entry,
    score: round2(entry.score),
    accuracy:
      entry.attempted > 0
        ? Math.round((entry.correct / entry.attempted) * 100)
        : 0,
  }));

  const focusAreas = [...topicRows].sort((a, b) => a.accuracy - b.accuracy);

  return {
    config: cfg,
    marksCorrect,
    marksWrong,
    totalQuestions,
    totalScore,
    dynamicMaxMarks,
    percentage,
    correct,
    wrong,
    unattempted,
    keyPending,
    sections,
    topicRows,
    focusAreas,
  };
}

/**
 * Trigger a browser file download with the given text content.
 */
export function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Build CSV string for an exam result.
 */
export function buildResultCsv(result, stats, config = DEFAULT_EXAM_CONFIG, options = {}) {
  const cfg = normalizeExamConfig(config || result?.examConfig || stats?.config);
  const marksCorrect = Number(cfg.marksCorrect) || 0;
  const marksWrong = Number(cfg.marksWrong) || 0;
  const sectionDefs = stats?.sections || getExamSections(cfg, result.questions);

  const escape = (val) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const sectionLabelFor = (q) => {
    const qNo = Number(q.questionNumber) || 1;
    return (
      sectionDefs.find((s) => qNo >= Number(s.from) && qNo <= Number(s.to))?.label ||
      sectionDefs[0]?.label ||
      'All Questions'
    );
  };

  const lines = [
    [
      'Q.No',
      'Question ID',
      'Section',
      'Topic',
      'My Answer',
      'Accepted Key',
      'Status',
      'Marks',
    ].join(','),
  ];

  const onlyWrong = Boolean(options.onlyWrong);
  for (const q of result.questions) {
    const myAns = result.answers[q.id] || '';
    const outcome = gradeQuestion(q, myAns);
    if (onlyWrong && outcome !== 'wrong' && outcome !== 'unanswered') continue;
    const marks = outcome === 'correct' ? marksCorrect : outcome === 'wrong' ? marksWrong : 0;
    const keyLabel = q.dropped
      ? `DROPPED (+${formatMarks(marksCorrect)})`
      : formatAcceptedOptions(q.acceptedOptions, q.answer);

    lines.push(
      [
        q.questionNumber ?? '',
        q.questionId || '',
        sectionLabelFor(q),
        q.topic || 'General',
        myAns ? `${myAns} (${OPTION_KEYS.indexOf(myAns) + 1})` : 'None',
        keyLabel,
        outcome,
        marks,
      ]
        .map(escape)
        .join(',')
    );
  }

  lines.push('');
  for (const section of sectionDefs) {
    lines.push(
      `${escape(section.label)} Score,${section.score ?? 0}/${section.maxMarks ?? 0}`
    );
  }
  lines.push(`Total Score,${stats.totalScore}/${stats.dynamicMaxMarks}`);
  lines.push(`Key Pending,${stats.keyPending}`);

  return lines.join('\n');
}
