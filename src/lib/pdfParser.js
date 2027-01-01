import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const OPTION_KEYS = ['A', 'B', 'C', 'D'];
export const NUMBER_TO_LETTER = { '1': 'A', '2': 'B', '3': 'C', '4': 'D' };
export const LETTER_TO_NUMBER = { A: 1, B: 2, C: 3, D: 4 };

const LOW_TEXT_CHAR_THRESHOLD = 80;
// Scanned CBT screenshots embed ~4px/pt images. Extracting the native ImageBitmap
// (instead of re-rendering the whole PDF page) is both ~3x faster and far sharper.
const OCR_TARGET_PX_PER_PT = 2.2;
const OCR_MAX_CANVAS_WIDTH = 1600;
const OCR_RENDER_SCALE = 2.1; // fallback when no embedded bitmap exists
const OCR_LANG_PATH = '/';
const MAX_QUESTION_NUMBER = 1000; // exam-agnostic (supports 50, 90, 100, 150, 200+ Qs)

/**
 * Default UGC NET comprehension passage ranges (Subject 87 CS & Applications).
 * Also supplemented dynamically by explicit "Q. X-Y" / "Questions X to Y" headers.
 */
const KNOWN_PASSAGE_RANGES = [
  { start: 1, end: 5, label: 'Paper 1 • Data Interpretation (Q.1–5)' },
  { start: 46, end: 50, label: 'Paper 1 • Reading Comprehension (Q.46–50)' },
  { start: 141, end: 145, label: 'Paper 2 • Comprehension Passage I (Q.141–145)' },
  { start: 146, end: 150, label: 'Paper 2 • Comprehension Passage II (Q.146–150)' },
];

/**
 * Normalize an option label ('1'..'4' or 'a'..'d') to uppercase letter 'A'..'D'.
 */
export function normalizeOptionLabel(raw) {
  if (raw === null || raw === undefined) return null;
  const upper = String(raw).trim().toUpperCase();
  if (OPTION_KEYS.includes(upper)) return upper;
  if (NUMBER_TO_LETTER[upper]) return NUMBER_TO_LETTER[upper];
  return null;
}

/**
 * Normalize an option label ('1'..'4' or 'a'..'d') to 1-based number 1..4.
 */
export function normalizeOptionNumber(raw) {
  const letter = normalizeOptionLabel(raw);
  return letter ? LETTER_TO_NUMBER[letter] : null;
}

/**
 * Convert a question's answer (single letter, number, or number[]) to canonical number[].
 */
export function normalizeAcceptedOptions(answer) {
  if (Array.isArray(answer)) {
    const nums = answer
      .map((v) => normalizeOptionNumber(v))
      .filter((n) => n !== null);
    return Array.from(new Set(nums)).sort((a, b) => a - b);
  }
  if (typeof answer === 'number' && answer >= 1 && answer <= 4) {
    return [answer];
  }
  if (typeof answer === 'string') {
    const trimmed = answer.trim();
    if (!trimmed) return [];
    // Multi-option strings like "1, 3", "1/2", "A & C", "1 4"
    const parts = trimmed.split(/[\s,;/&]+/).filter(Boolean);
    const nums = parts
      .map((p) => normalizeOptionNumber(p.replace(/[()]/g, '')))
      .filter((n) => n !== null);
    return Array.from(new Set(nums)).sort((a, b) => a - b);
  }
  return [];
}

/**
 * Format accepted option numbers (e.g. [1, 3]) as human-readable label.
 */
export function formatAcceptedOptions(acceptedOptions, fallbackLetter = '') {
  const nums = normalizeAcceptedOptions(
    acceptedOptions && acceptedOptions.length > 0 ? acceptedOptions : fallbackLetter
  );
  if (nums.length === 0) return 'Key Pending';
  return nums.map((n) => `${n} (${OPTION_KEYS[n - 1]})`).join(', ');
}

/**
 * Determine paper section (1 or 2) from question number.
 */
export function getPaperForQuestion(qNo) {
  return Number(qNo) >= 51 ? 2 : 1;
}

/**
 * Render a PDF.js page to an offscreen canvas (used for OCR and low-density snapshots).
 */
async function renderPageToCanvas(page, scale = 1.6, grayscaleForOcr = false) {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) {
    throw new Error('Could not create 2D canvas context.');
  }
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (grayscaleForOcr && 'filter' in context) {
    context.filter = 'grayscale(1) contrast(1.25)';
  }
  await page.render({ canvasContext: context, viewport }).promise;
  return canvas;
}

/**
 * For scanned/image-only PDFs, pull the native embedded ImageBitmap straight out of
 * pdf.js instead of re-rendering the page at low resolution. Preserves sharp glyphs
 * (exact question stems & numeric options) and cuts OCR time by ~3x.
 * Returns null when the page has no usable large embedded image.
 */
export async function renderEmbeddedImageForOcr(page, targetWidthPx) {
  try {
    const ops = await page.getOperatorList();
    const candidates = [];
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (ops.fnArray[i] !== pdfjsLib.OPS.paintImageXObject) continue;
      const imgObj = page.objs.get(ops.argsArray[i][0]);
      if (!imgObj || imgObj.width < 600 || imgObj.height < 600) continue;
      if (!imgObj.bitmap && !(imgObj.data && imgObj.data.length >= imgObj.width * imgObj.height)) {
        continue;
      }
      candidates.push(imgObj);
    }
    if (candidates.length === 0) {
      console.warn('[OCR] no large embedded images found; using page render');
      return null;
    }
    // If multiple images exist (common: 2 question screenshots per page), full-page render
    // captures the whole page layout more reliably than picking one image.
    if (candidates.length > 1) {
      return null;
    }

    // If a page has multiple layered images, prefer the one with the most dark ink.
    let best = candidates[0];
    if (candidates.length > 1) {
      let bestScore = -1;
      for (const c of candidates) {
        const probe = document.createElement('canvas');
        probe.width = 80;
        probe.height = 80;
        const pctx = probe.getContext('2d', { willReadFrequently: true });
        if (!pctx) continue;
        pctx.fillStyle = '#fff';
        pctx.fillRect(0, 0, 80, 80);
        try {
          if (c.bitmap) pctx.drawImage(c.bitmap, 0, 0, 80, 80);
          else {
            const tmp = document.createElement('canvas');
            tmp.width = c.width;
            tmp.height = c.height;
            tmp.getContext('2d').putImageData(
              new ImageData(new Uint8ClampedArray(c.data), c.width, c.height),
              0,
              0
            );
            pctx.drawImage(tmp, 0, 0, 80, 80);
            tmp.width = 0;
            tmp.height = 0;
          }
          const px = pctx.getImageData(0, 0, 80, 80).data;
          let dark = 0;
          for (let j = 0; j < px.length; j += 4) {
            if (px[j] < 170 && px[j + 1] < 170 && px[j + 2] < 170) dark++;
          }
          if (dark > bestScore) {
            bestScore = dark;
            best = c;
          }
        } catch {
          // ignore unusable candidate
        }
        probe.width = 0;
        probe.height = 0;
      }
    }

    const scale = Math.min(1, targetWidthPx / best.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(best.width * scale));
    canvas.height = Math.max(1, Math.round(best.height * scale));
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.filter = 'grayscale(1) contrast(1.25)';
    if (best.bitmap) {
      ctx.drawImage(best.bitmap, 0, 0, canvas.width, canvas.height);
    } else {
      const tmp = document.createElement('canvas');
      tmp.width = best.width;
      tmp.height = best.height;
      tmp.getContext('2d').putImageData(
        new ImageData(new Uint8ClampedArray(best.data), best.width, best.height),
        0,
        0
      );
      ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);
      tmp.width = 0;
      tmp.height = 0;
    }
    return canvas;
  } catch (err) {
    console.warn('[OCR] embedded image extraction failed, falling back to page render:', err);
    return null;
  }
}

/**
 * Reconstruct reading order for a single page's positioned PDF text items.
 * Handles basic single-column and two-column layouts by sorting within Y-line buckets,
 * and detecting a wide central gutter across multiple lines when present.
 */
function reconstructReadingOrder(items, pageWidth = 600) {
  const cleanItems = items
    .filter((it) => 'str' in it && it.str && it.str.trim().length > 0)
    .map((it) => ({
      str: it.str.trim(),
      x: it.transform ? it.transform[4] : 0,
      y: it.transform ? it.transform[5] : 0,
      w: typeof it.width === 'number' ? it.width : 0,
    }));

  if (cleanItems.length === 0) return [];

  // Detect two-column layout heuristic:
  // Count items clearly in left half vs right half with very few items crossing center band
  const center = pageWidth * 0.5;
  const gutterHalf = Math.max(12, pageWidth * 0.03);
  let leftCount = 0;
  let rightCount = 0;
  let crossingCount = 0;
  for (const it of cleanItems) {
    const rightEdge = it.x + it.w;
    if (rightEdge < center - gutterHalf) leftCount++;
    else if (it.x > center + gutterHalf) rightCount++;
    else if (it.x < center - gutterHalf && rightEdge > center + gutterHalf) crossingCount++;
  }

  const isTwoColumn =
    leftCount >= 12 &&
    rightCount >= 12 &&
    crossingCount <= Math.min(leftCount, rightCount) * 0.12;

  const groupToLines = (subset) => {
    const Y_TOLERANCE = 3.5;
    const buckets = [];
    for (const it of subset) {
      let bucket = buckets.find((b) => Math.abs(b.y - it.y) <= Y_TOLERANCE);
      if (!bucket) {
        bucket = { y: it.y, items: [] };
        buckets.push(bucket);
      }
      bucket.items.push(it);
    }
    buckets.sort((a, b) => b.y - a.y);
    return buckets
      .map((b) => {
        b.items.sort((a, c) => a.x - c.x);
        return b.items
          .map((x) => x.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
      })
      .filter((line) => line.length > 0);
  };

  if (isTwoColumn) {
    const leftItems = cleanItems.filter((it) => it.x + it.w * 0.5 < center);
    const rightItems = cleanItems.filter((it) => it.x + it.w * 0.5 >= center);
    return [...groupToLines(leftItems), ...groupToLines(rightItems)];
  }

  return groupToLines(cleanItems);
}

/**
 * Open a PDF File via Blob URL so pdf.js streams it in the worker without
 * duplicating a large 60MB+ ArrayBuffer on the main thread.
 */
async function openPdfDocument(file) {
  const blobUrl = URL.createObjectURL(file);
  const loadingTask = pdfjsLib.getDocument({ url: blobUrl });
  const pdf = await loadingTask.promise;
  return {
    pdf,
    cleanup: () => {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // ignore
      }
    },
  };
}

const yieldToUi = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Extract positioned text per page from a PDF File object.
 * Detects low-text-density pages (scanned pages/tables/passages) and either
 * runs Tesseract.js OCR (if enableOcr=true) or flags them for manual/image review.
 */
export async function extractPdfPages(file, options = {}) {
  const {
    enableOcr = false,
    startPage = null,
    endPage = null,
    onProgress = null,
    signal = null,
    label = 'PDF',
    captureSnapshots = false,
  } = options;

  const { pdf, cleanup } = await openPdfDocument(file);
  const pages = [];
  const lowDensityPages = [];

  const firstPage = startPage
    ? Math.max(1, Math.min(pdf.numPages, Number(startPage)))
    : 1;
  const lastPage = endPage
    ? Math.max(firstPage, Math.min(pdf.numPages, Number(endPage)))
    : pdf.numPages;
  const totalPagesToProcess = lastPage - firstPage + 1;
  const startedAt = Date.now();

  const reportProgress = (
    completedCount,
    pageNumber,
    usingOcr,
    ocrWorkers = 1,
    etaOverride = 'auto'
  ) => {
    if (!onProgress) return;
    const elapsedMs = Date.now() - startedAt;
    const avgMs = completedCount > 0 ? elapsedMs / completedCount : 0;
    const remaining = Math.max(0, totalPagesToProcess - completedCount);
    const etaMs =
      etaOverride !== 'auto'
        ? etaOverride
        : completedCount >= 2
        ? Math.round(avgMs * remaining)
        : null;
    onProgress({
      label,
      pageNumber,
      currentPage: completedCount,
      totalPages: totalPagesToProcess,
      totalPdfPages: pdf.numPages,
      usingOcr,
      elapsedMs,
      etaMs,
      ocrWorkers,
    });
  };

  try {
    // Pass 1: fast coordinate-based extraction for all pages in range
    const pendingOcrIndices = [];
    for (let pageNum = firstPage; pageNum <= lastPage; pageNum++) {
      if (signal?.aborted) {
        const err = new Error('Parsing cancelled.');
        err.name = 'AbortError';
        throw err;
      }

      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();

      const lines = reconstructReadingOrder(content.items, viewport.width);
      const rawCharCount = lines.join(' ').length;
      const positionedItemCount = content.items.filter(
        (item) => typeof item.str === 'string' && item.str.trim()
      ).length;
      const joinedText = lines.join(' ');
      // DigiLM CBT screenshot pages: metadata/IDs are in text layer, but question+options are images.
      const looksLikeDigilmScreenshot =
        (/Question\s*ID\s*:/i.test(joinedText) && (/Option\s*1\s*ID\s*:/i.test(joinedText) || /Chosen\s*Option\s*:/i.test(joinedText))) ||
        (/Question\s*Number\s*:/i.test(joinedText) && /Question\s*ID\s*:/i.test(joinedText));
      const isLowDensity =
        rawCharCount < LOW_TEXT_CHAR_THRESHOLD || positionedItemCount < 5 || (enableOcr && looksLikeDigilmScreenshot);
      let snapshotUrl = null;

      if (isLowDensity && captureSnapshots && !enableOcr) {
        const thumbCanvas = await renderPageToCanvas(page, 0.75);
        try {
          snapshotUrl = thumbCanvas.toDataURL('image/jpeg', 0.75);
        } finally {
          thumbCanvas.width = 0;
          thumbCanvas.height = 0;
        }
      }

      const idx = pages.length;
      pages.push({ pageNumber: pageNum, lines, isLowDensity });

      if (isLowDensity) {
        lowDensityPages.push({
          pageNumber: pageNum,
          charCount: rawCharCount,
          ocrApplied: enableOcr,
          snapshotUrl,
        });
        if (enableOcr) {
          pendingOcrIndices.push(idx);
        }
      }

      reportProgress(idx + 1, pageNum, false, 1, null);
      await yieldToUi();
    }

    // Pass 2: parallel Tesseract.js worker pool ONLY for low-text-density pages
    if (enableOcr && pendingOcrIndices.length > 0) {
      const hw = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
      const poolSize = Math.min(pendingOcrIndices.length, Math.min(6, Math.max(2, hw)));
      const ocrStartedAt = Date.now();
      if (onProgress) {
        onProgress({
          label,
          pageNumber: firstPage,
          currentPage: totalPagesToProcess - pendingOcrIndices.length,
          totalPages: totalPagesToProcess,
          totalPdfPages: pdf.numPages,
          usingOcr: true,
          elapsedMs: ocrStartedAt - startedAt,
          etaMs: null,
          ocrWorkers: poolSize,
        });
      }
      const { createWorker } = await import('tesseract.js');
      const workers = [];
      const nonOcrCount = totalPagesToProcess - pendingOcrIndices.length;
      let completed = nonOcrCount;

      const ocrLang = options.ocrLanguage === 'eng+hin' ? 'eng+hin' : 'eng';
      const createOcrWorker = async () => {
        const langs = ocrLang === 'eng+hin' ? ['eng+hin', 'eng'] : ['eng'];
        for (const lang of langs) {
          try {
            return await createWorker(lang, 1, {
              langPath: OCR_LANG_PATH,
              gzip: false,
              cacheMethod: 'none',
            });
          } catch (err) {
            console.warn(`[OCR] Local traineddata unavailable for ${lang}:`, err);
          }
        }
        return await createWorker(ocrLang);
      };

      const computeOcrEta = () => {
        const ocrDone = completed - nonOcrCount;
        if (ocrDone < 1) return null;
        const ocrRemaining = Math.max(0, pendingOcrIndices.length - ocrDone);
        return Math.round(((Date.now() - ocrStartedAt) / ocrDone) * ocrRemaining);
      };

      try {
        // Initialize all OCR workers in parallel and use PSM 6 (fast uniform text block)
        const workerPromises = Array.from({ length: poolSize }, async () => {
          const w = await createOcrWorker();
          await w.setParameters({
            tessedit_pageseg_mode: '6',
            preserve_interword_spaces: '1',
          });
          return w;
        });
        workers.push(...(await Promise.all(workerPromises)));

        let cursor = 0;
        const runWorker = async (worker) => {
          while (cursor < pendingOcrIndices.length) {
            if (signal?.aborted) {
              const err = new Error('Parsing cancelled.');
              err.name = 'AbortError';
              throw err;
            }
            const pageIdx = pendingOcrIndices[cursor++];
            const pageNum = pages[pageIdx].pageNumber;

            reportProgress(completed, pageNum, true, poolSize, computeOcrEta());

            const page = await pdf.getPage(pageNum);
            const viewport = page.getViewport({ scale: 1 });
            const targetWidth = Math.min(
              OCR_MAX_CANVAS_WIDTH,
              Math.round(viewport.width * OCR_TARGET_PX_PER_PT)
            );
            const canvas =
              (await renderEmbeddedImageForOcr(page, targetWidth)) ||
              (await renderPageToCanvas(page, OCR_RENDER_SCALE, true));
            try {
              const result = await worker.recognize(canvas);
              const rawText = result?.data?.text || '';
              const ocrLines = rawText
                .split(/\r?\n/)
                .map((l) => l.replace(/\s+/g, ' ').trim())
                .filter((l) => l.length > 0);
              if (ocrLines.length > 0) {
                const original = pages[pageIdx].lines || [];
                const hasAnchors = original.some(l => /\b(?:Q\.?\s*\d+|Question\s*(?:Number|ID|No)\s*:|SubQuestion\s*No\s*:|Option\s*\d+\s*ID\s*:)/i.test(l));
                if (hasAnchors) {
                  // Keep anchor/ID lines from text layer and add OCR lines (deduped) for content.
                  const seen = new Set(ocrLines.map(l => l.toLowerCase()));
                  const kept = original.filter(l => /\b(?:Q\.?\s*\d+|Question\s*(?:Number|ID|No)\s*:|SubQuestion\s*No\s*:|Option\s*\d+\s*ID\s*:|Question\s*Type\s*:|Status\s*:|Chosen\s*Option\s*:|Options?\s*[1-4]\s*[.:)\-]?\s*[1-4]\b)\b/i.test(l) && !seen.has(l.toLowerCase()));
                  pages[pageIdx].lines = [...ocrLines, ...kept];
                } else {
                  pages[pageIdx].lines = ocrLines;
                }
              }
            } finally {
              canvas.width = 0;
              canvas.height = 0;
            }

            completed++;
            reportProgress(completed, pageNum, true, poolSize, computeOcrEta());
            await yieldToUi();
          }
        };

        await Promise.all(workers.map((w) => runWorker(w)));
      } finally {
        await Promise.all(workers.map((w) => w.terminate().catch(() => {})));
      }
    }

    return {
      pages,
      totalPdfPages: pdf.numPages,
      pagesParsed: pages.length,
      lowDensityPages,
    };
  } finally {
    cleanup();
  }
}

/**
 * De-duplicate repeated headers/footers, URLs, page numbers, and stray punctuation.
 */
function cleanNoiseLines(pageObjects) {
  const pageCount = pageObjects.length;
  const lineFreq = new Map();

  if (pageCount >= 3) {
    for (const p of pageObjects) {
      const uniqueInPage = new Set(p.lines.map((l) => l.toLowerCase()));
      for (const line of uniqueInPage) {
        if (line.length >= 4 && line.length <= 120) {
          lineFreq.set(line, (lineFreq.get(line) || 0) + 1);
        }
      }
    }
  }

  const repeatedThreshold = Math.max(3, Math.ceil(pageCount * 0.5));
  const repeatedLines = new Set();
  for (const [line, count] of lineFreq.entries()) {
    if (count >= repeatedThreshold) {
      repeatedLines.add(line);
    }
  }

  const urlPattern = /(?:https?:\/\/|www\.|cdn\d*\.\w+\.com\/)\S+/i;
  const pageNumberPattern = /^page\s*\d+(\s*(of|\/)\s*\d+)?$/i;
  const onlyNumberFooterPattern = /^\d{1,3}\s*\/\s*\d{1,3}$/;
  const timestampLinePattern =
    /^\d{1,2}[/.]\d{1,2}[/.]\d{2,4}(?:\s*,?\s*\d{1,2}:\d{2}(?::\d{2})?)?(?:\s*(?:am|pm))?$/i;
  // NTA CBT screenshot metadata / browser header noise (never part of a question stem)
  const cbtMetadataLinePattern =
    /^(?:options?\s*[1-4]\s*[.:)\-]?\s*[1-4]\s*$|question\s*type\s*[:\-]|option\s*[1-4]\s*(?:id|[i1l|]d|[i1l|]0)\s*[:\-]|status\s*[:\-]|chosen\s*option\s*[:\-]|correct\s*marks\s*[:\-]|marks\s*[:\-]|candidate\s*[:\-]|test\s*date\s*[:\-]|time\s*left\s*[:\-]|instructions?\s*[:\-])/i;
  const examCodePattern =
    /^(paper\s*[-–]?\s*[i1v2]+|code\s*[:\-]?\s*[a-z0-9\-]+|set\s*[:\-]?\s*[a-z0-9]+)$/i;
  const strayPunctuationPattern = /^[\s\-_=*~•·.,:;|\\\/\[\]{}()<>]+$/;

  const cbtOptionsHeaderPattern = /^options?\s*[1-4]\s*[.:)\-]?\s*[1-4]\b/i;
  const qStartLinePattern =
    /^\s*(?:Question|Q\.?\s*No\.?)\s*[:\-.]?\s*\d{1,3}\b|^\s*[QO]\s*[.,:]?\s*\d{1,3}\b/i;
  const questionIdLinePattern =
    /(?:Question\s*ID|Q\.?\s*ID|QID)\s*[:\-]?\s*[A-Z0-9]{4,20}/i;

  const cleaned = [];
  let inCbtMetadataTail = false;
  for (const p of pageObjects) {
    for (const rawLine of p.lines) {
      let line = rawLine.replace(/\s+/g, ' ').trim();
      if (!line) continue;
      // Strip standalone URL footer/header lines or trailing URLs
      if (urlPattern.test(line)) {
        line = line.replace(urlPattern, '').replace(/\s+/g, ' ').trim();
        if (!line) continue;
      }
      if (pageNumberPattern.test(line)) continue;
      if (onlyNumberFooterPattern.test(line)) continue;
      if (timestampLinePattern.test(line)) continue;
      if (strayPunctuationPattern.test(line)) continue;

      // NTA CBT screenshots end each question with "Options 1. 1 / 2.2 / 3.3 / 4.4"
      // followed by Question Type, Question ID, Option IDs, Status and Chosen Option.
      // Drop that metadata tail (but keep Question ID so answer keys still match by QID).
      if (inCbtMetadataTail) {
        if (qStartLinePattern.test(line)) {
          inCbtMetadataTail = false;
        } else {
          if (questionIdLinePattern.test(line)) {
            cleaned.push({ line, pageNumber: p.pageNumber });
          }
          continue;
        }
      }
      if (cbtOptionsHeaderPattern.test(line)) {
        inCbtMetadataTail = true;
        continue;
      }

      if (cbtMetadataLinePattern.test(line)) continue;
      if (repeatedLines.has(line.toLowerCase())) continue;
      if (examCodePattern.test(line) && line.length < 30) continue;
      cleaned.push({ line, pageNumber: p.pageNumber });
    }
  }

  return cleaned;
}

/**
 * Extract Question ID from a block of text (e.g. "Question ID : 9561771234", "QID: NTA26120001").
 */
function extractQuestionId(blockText) {
  const match = blockText.match(
    /(?:Question\s*ID|Q\.?\s*ID|QID)\s*[:\-]?\s*([A-Z0-9]{4,20})/i
  );
  return match ? match[1] : '';
}

/**
 * Strip embedded metadata lines (Question ID, Option IDs, Chosen Option, etc.) from stem text.
 */
function stripMetadataNoise(text) {
  return text
    .replace(/(?:Question\s*ID|Q\.?\s*ID|QID)\s*[:\-]?\s*[A-Z0-9]{4,20}/gi, '')
    .replace(/Option\s*[1-4]\s*(?:ID|[I1l|]D|[I1l|]0)\s*[:\-]?\s*[A-Z0-9]{4,20}/gi, '')
    .replace(/^\s*Options?\s*[1-4]\s*[.:)\-]?\s*[1-4]\s*$/gim, '')
    .replace(/^\s*[1-4]\s*[.)]\s*[1-4]\s*$/gim, '')
    .replace(/Options?\s*[1-4]\s*[.:)\-]?\s*[1-4]\b/gi, '')
    .replace(/Question\s*Type\s*[:\-]?\s*\S+/gi, '')
    .replace(/Correct\s*Marks\s*[:\-]?\s*[+\-]?\d+(?:\.\d+)?/gi, '')
    .replace(/Marks\s*[:\-]?\s*[+\-]?\d+(?:\.\d+)?/gi, '')
    .replace(/Status\s*[:\-]?\s*(?:Answered|Not\s*Answered|Marked\s*For\s*Review|Not\s*Visited)/gi, '')
    .replace(/Chosen\s*Option\s*[:\-]?\s*[A-D1-4\-]*/gi, '')
    .replace(/SubQuestion\s*No\s*[:\-]?\s*\d{1,3}/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse question text and options A/B/C/D from a single question block.
 */
function parseOptionsFromBlock(blockText) {
  const markerPatterns = [
    { regex: /(?:^|[\s\n])Option\s*([1-4])\s*[:\.\-\—\)]?(?!\s*(?:ID|1D)\b)\s*/gi },
    { regex: /(?:^|[\s\n])\(\s*([1-4])\s*\)\s*/g },
    { regex: /(?:^|[\s\n])\(\s*([A-Da-d])\s*\)\s*/g },
    { regex: /(?:^|[\s\n])([A-Da-d])\)\s+/g },
    { regex: /(?:^|[\s\n])([A-Da-d])\.\s+/g },
    { regex: /(?:^|[\s\n])([1-4])\)\s+/g },
    // Numeric dotted options used in NTA CBT screenshots ("1. ... 2. ...")
    { regex: /(?:^|[\s\n])([1-4])\.\s+/g },
  ];

  let bestMarkers = [];

  for (const { regex } of markerPatterns) {
    const matches = [];
    let match;
    while ((match = regex.exec(blockText)) !== null) {
      const label = normalizeOptionLabel(match[1]);
      if (!label) continue;
      const full = match[0];
      const leadingWs = full.length - full.trimStart().length;
      matches.push({
        label,
        start: match.index + leadingWs,
        contentStart: match.index + full.length,
      });
    }

    const ordered = [];
    let expectedIdx = 0;
    for (const m of matches) {
      const labelIdx = OPTION_KEYS.indexOf(m.label);
      if (labelIdx === expectedIdx) {
        ordered.push(m);
        expectedIdx++;
        if (expectedIdx === 4) break;
      } else if (ordered.length === 0 && labelIdx === 0) {
        ordered.push(m);
        expectedIdx = 1;
      }
    }

    const candidate = ordered.length >= 2 ? ordered : matches;
    const deduped = [];
    const seen = new Set();
    for (const m of candidate) {
      if (!seen.has(m.label)) {
        seen.add(m.label);
        deduped.push(m);
      }
    }

    if (deduped.length > bestMarkers.length) {
      bestMarkers = deduped;
    }
    if (bestMarkers.length === 4) break;
  }

  if (bestMarkers.length === 0) {
    return {
      questionText: stripMetadataNoise(blockText),
      options: { A: '', B: '', C: '', D: '' },
      detectedOptionCount: 0,
    };
  }

  bestMarkers.sort((a, b) => a.start - b.start);
  const questionText = stripMetadataNoise(blockText.slice(0, bestMarkers[0].start));
  const options = { A: '', B: '', C: '', D: '' };

  for (let i = 0; i < bestMarkers.length; i++) {
    const current = bestMarkers[i];
    const nextStart =
      i + 1 < bestMarkers.length ? bestMarkers[i + 1].start : blockText.length;
    let rawOptionText = blockText.slice(current.contentStart, nextStart);

    if (current.label === 'D' || i === bestMarkers.length - 1) {
      const stopMatch = rawOptionText.match(
        /(?:\n\s*(?:ans(?:wer)?|correct\s*answer|explanation|solution|note|hint|options?|question\s*(?:type|id)|option\s*[1-4]\s*id|status|chosen\s*option|correct\s*marks|marks)\s*[:\-.]?)|(?:\n\s*(?:\(\s*5\s*\)|\(\s*E\s*\)|E[\)\.]\s+))/i
      );
      if (stopMatch) {
        rawOptionText = rawOptionText.slice(0, stopMatch.index);
      }
      const optLines = rawOptionText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      rawOptionText = optLines.length > 0 ? optLines[0] : '';
    }

    options[current.label] = stripMetadataNoise(rawOptionText);
  }

  const detectedOptionCount = OPTION_KEYS.filter((k) => options[k].length > 0).length;
  return { questionText, options, detectedOptionCount };
}

/**
 * Detect comprehension passage blocks and map ranges (e.g. 1-5, 46-50, 141-145, 146-150)
 * into a shared passage store keyed by passageId.
 */
function detectPassagesFromLines(cleanedLines) {
  const passages = {};
  const rangePattern =
    /(?:sub[- ]?questions?|questions?|directions?|comprehension|read\s+the\s+following\s+passage|passage)[^.\n]{0,40}?\bQ?\.?\s*[\[(]?\s*(\d{1,3})\s*(?:[-–—]|to)\s*Q?\.?\s*[\[(]?\s*(\d{1,3})\s*[\])]?\b/i;
  const qStartPattern = /^\s*(?:Q\.?\s*(\d{1,3})[\.\)]?|(\d{1,3})[\.\)])\s+/i;

  for (let i = 0; i < cleanedLines.length; i++) {
    const { line, pageNumber } = cleanedLines[i];
    const match = line.match(rangePattern);
    if (!match) continue;

    const start = parseInt(match[1], 10);
    const end = parseInt(match[2], 10);
    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      end < start ||
      end - start > 10 ||
      end > MAX_QUESTION_NUMBER
    ) {
      continue;
    }

    const passageLines = [line];
    for (let j = i + 1; j < Math.min(cleanedLines.length, i + 25); j++) {
      const nextLine = cleanedLines[j].line;
      if (qStartPattern.test(nextLine)) break;
      passageLines.push(nextLine);
    }

    const id = `P-${start}-${end}`;
    const knownMeta = KNOWN_PASSAGE_RANGES.find(
      (r) => r.start === start && r.end === end
    );
    passages[id] = {
      id,
      rangeStart: start,
      rangeEnd: end,
      title: knownMeta ? knownMeta.label : `Passage (Q.${start}–${end})`,
      text: passageLines.join('\n').trim(),
      pageNumber,
    };
  }

  return passages;
}

/**
 * Find the passageId covering a given question number (if any).
 */
export function findPassageIdForQuestion(qNo, passages) {
  for (const p of Object.values(passages || {})) {
    if (qNo >= p.rangeStart && qNo <= p.rangeEnd) {
      return p.id;
    }
  }
  return null;
}

/**
 * Detect whether a PDF uses the official NTA DigiLM Question Paper format:
 * "Question Number : 1 Question Id : 4255894905 ... Options : 42558919056. 1"
 * where the question stem/options are embedded images between the header and "Options :".
 */
function isNtaDigiLmPaper(pages) {
  for (const p of pages.slice(0, 10)) {
    const joined = p.lines.join('\n');
    if (
      /Question\s+Number\s*:\s*\d+\s+Question\s+Id\s*:\s*\d{6,}/i.test(joined) &&
      /Options\s*:/i.test(joined)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Detect whether a PDF is an NTA DigiLM Candidate Response Sheet:
 * "Q.1 ... Options 1. 1 ... Question Type : MCQ ... Question ID : 6119872158"
 * where the question stem, tables, math formulas, and options 1–4 are embedded images.
 */
function isNtaResponseSheet(pages) {
  for (const p of pages.slice(0, 10)) {
    const joined = p.lines.join('\n');
    if (
      /\bQ\.?\s*\d{1,3}\b/.test(joined) &&
      /Question\s+ID\s*:\s*\d{6,}/i.test(joined) &&
      (/Options\s+1\.\s*1/i.test(joined) || /Option\s+1\s+ID\s*:/i.test(joined))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Fast, zero-OCR parser for NTA DigiLM Candidate Response Sheet PDFs.
 * Preserves math formulas, Hindi/English text, tables, and diagrams by cropping
 * the exact question & comprehension regions from each page using PDF coordinates.
 */
async function parseNtaResponseSheet(file, options = {}, existingPdf = null) {
  const { startPage = null, endPage = null, onProgress = null, signal = null } = options;
  const pdf =
    existingPdf ||
    (await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise);

  const firstPage = startPage ? Math.max(1, Math.min(pdf.numPages, Number(startPage))) : 1;
  const lastPage = endPage ? Math.max(firstPage, Math.min(pdf.numPages, Number(endPage))) : pdf.numPages;
  const totalPagesToProcess = lastPage - firstPage + 1;
  const startedAt = Date.now();

  if (onProgress) {
    onProgress({
      label: 'NTA Response Sheet Crop',
      pageNumber: firstPage,
      currentPage: 0,
      totalPages: totalPagesToProcess,
      totalPdfPages: pdf.numPages,
      usingOcr: false,
      elapsedMs: 0,
      etaMs: null,
      ocrWorkers: 0,
    });
  }

  const CROP_SCALE = 1.6;
  const seenQIds = new Set();
  const questions = [];
  const rawCompList = []; // { qNo, imageUrl, pageNumber }

  const qMarkerRe = /^Q\.?\s*(\d{1,3})\b/;
  const optStartRe = /^Options\s+1\./i;
  const qidRe = /^Question\s+ID\s*:\s*(\d{6,14})/i;
  const optIdRe = /^Option\s+([1-4])\s+ID\s*:\s*(\d{6,14})/i;
  const compRe = /^Comprehension\s*:?$/i;
  const subQRe = /^SubQuestion\s+No\s*:\s*(\d{1,3})/i;

  for (let pageNum = firstPage; pageNum <= lastPage; pageNum++) {
    if (signal?.aborted) {
      const err = new Error('Parsing cancelled.');
      err.name = 'AbortError';
      throw err;
    }

    const page = await pdf.getPage(pageNum);
    const { lines } = await getPositionedLinesForPage(page);

    const markers = [];
    for (let i = 0; i < lines.length; i++) {
      const txt = lines[i].text;
      if (compRe.test(txt)) {
        markers.push({ type: 'comprehension', index: i, y: lines[i].y });
      } else if (subQRe.test(txt)) {
        const sm = txt.match(subQRe);
        markers.push({ type: 'subquestion', index: i, y: lines[i].y, qNo: parseInt(sm[1], 10) });
      } else if (qMarkerRe.test(txt)) {
        const qm = txt.match(qMarkerRe);
        const qNo = parseInt(qm[1], 10);
        if (qNo >= 1 && qNo <= 150) {
          markers.push({ type: 'question', index: i, y: lines[i].y, qNo });
        }
      } else if (optStartRe.test(txt)) {
        markers.push({ type: 'options', index: i, y: lines[i].y });
      }
    }

    const hasQuestions = markers.some((m) => m.type === 'question');
    let canvas = null;
    try {
      if (hasQuestions) {
        canvas = await renderPageToCanvas(page, CROP_SCALE);
      }

      for (let mIdx = 0; mIdx < markers.length; mIdx++) {
        const m = markers[mIdx];

        if (m.type === 'comprehension' && canvas) {
          const nextSub = markers
            .slice(mIdx + 1)
            .find((x) => x.type === 'subquestion' || x.type === 'question');
          if (nextSub) {
            const topY = m.y - 4;
            const bottomY = nextSub.y + 12;
            const compImg = cropCanvasRegion(canvas, page, topY, bottomY, CROP_SCALE, 10, 12);
            if (compImg) {
              rawCompList.push({
                qNo: nextSub.qNo,
                imageUrl: compImg,
                pageNumber: pageNum,
              });
            }
          }
          continue;
        }

        if (m.type === 'question') {
          const nextOpt = markers
            .slice(mIdx + 1)
            .find((x) => x.type === 'options' || x.type === 'question');
          const nextBoundary = markers
            .slice(mIdx + 1)
            .find((x) => x.type === 'question' || x.type === 'comprehension');

          const metaStartIdx = nextOpt && nextOpt.type === 'options' ? nextOpt.index : m.index + 1;
          const metaEndIdx = nextBoundary ? nextBoundary.index : lines.length;

          let qid = '';
          const optionIds = [];
          for (let j = metaStartIdx; j < metaEndIdx; j++) {
            const t = lines[j].text;
            const qidm = t.match(qidRe);
            if (qidm) qid = qidm[1];
            const om = t.match(optIdRe);
            if (om) optionIds[parseInt(om[1], 10) - 1] = om[2];
          }

          const uniqueKey = qid || `qno-${m.qNo}`;
          if (seenQIds.has(uniqueKey)) continue;
          seenQIds.add(uniqueKey);

          const topY = m.y + 11;
          const bottomY =
            nextOpt && nextOpt.type === 'options' ? nextOpt.y + 12 : 24;
          const imgUrl = canvas
            ? cropCanvasRegion(canvas, page, topY, bottomY, CROP_SCALE, 10, 12)
            : null;

          questions.push({
            questionNumber: m.qNo,
            questionId: qid,
            paper: getPaperForQuestion(m.qNo),
            text: `Question ${m.qNo} (see embedded question image)`,
            options: {
              A: 'Option 1',
              B: 'Option 2',
              C: 'Option 3',
              D: 'Option 4',
            },
            optionIds,
            detectedOptionCount: 4,
            pageNumber: pageNum,
            passageId: null,
            questionImages: imgUrl ? [imgUrl] : [],
            isImageQuestion: true,
          });
        }
      }
    } finally {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    }

    if (onProgress) {
      const done = pageNum - firstPage + 1;
      const elapsedMs = Date.now() - startedAt;
      const etaMs = done >= 2 ? Math.round((elapsedMs / done) * (totalPagesToProcess - done)) : null;
      onProgress({
        label: 'NTA Response Sheet Crop',
        pageNumber: pageNum,
        currentPage: done,
        totalPages: totalPagesToProcess,
        totalPdfPages: pdf.numPages,
        usingOcr: false,
        elapsedMs,
        etaMs,
        ocrWorkers: 0,
      });
    }
  }

  // Group contiguous comprehension questions into shared passages (e.g. 1–5, 46–50, 141–145, 146–150)
  const passages = {};
  if (rawCompList.length > 0) {
    rawCompList.sort((a, b) => a.qNo - b.qNo);
    let groupStart = rawCompList[0];
    let groupEnd = rawCompList[0];

    const flushGroup = () => {
      const pid = `P-${groupStart.qNo}-${groupEnd.qNo}`;
      const knownMeta = KNOWN_PASSAGE_RANGES.find(
        (r) => r.start === groupStart.qNo && r.end === groupEnd.qNo
      );
      passages[pid] = {
        id: pid,
        rangeStart: groupStart.qNo,
        rangeEnd: groupEnd.qNo,
        title: knownMeta ? knownMeta.label : `Passage (Q.${groupStart.qNo}–${groupEnd.qNo})`,
        text: '',
        imageUrl: groupStart.imageUrl,
        pageNumber: groupStart.pageNumber,
      };
    };

    for (let i = 1; i < rawCompList.length; i++) {
      const cur = rawCompList[i];
      // Split if non-consecutive or >5 questions in one group (e.g. 141–145 vs 146–150)
      if (cur.qNo === groupEnd.qNo + 1 && cur.qNo - groupStart.qNo < 5) {
        groupEnd = cur;
      } else {
        flushGroup();
        groupStart = cur;
        groupEnd = cur;
      }
    }
    flushGroup();
  }

  for (const q of questions) {
    q.passageId = findPassageIdForQuestion(q.questionNumber, passages);
  }

  questions.sort((a, b) => a.questionNumber - b.questionNumber);

  return {
    questions,
    passages,
    meta: {
      totalPdfPages: pdf.numPages,
      pagesParsed: totalPagesToProcess,
      lowDensityPages: [],
      mode: 'nta_response_sheet_crop',
    },
  };
}

/**
 * Compute exact Y-coordinates of text lines on a PDF.js page (PDF coordinate space, top = higher Y).
 */
async function getPositionedLinesForPage(page) {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const Y_TOLERANCE = 3.5;
  const buckets = [];

  for (const it of content.items) {
    if (!('str' in it) || !it.str || !it.str.trim()) continue;
    const y = it.transform ? it.transform[5] : 0;
    const x = it.transform ? it.transform[4] : 0;
    let bucket = buckets.find((b) => Math.abs(b.y - y) <= Y_TOLERANCE);
    if (!bucket) {
      bucket = { y, items: [] };
      buckets.push(bucket);
    }
    bucket.items.push({ x, str: it.str.trim() });
  }

  buckets.sort((a, b) => b.y - a.y);
  return {
    pageHeight: viewport.height,
    pageWidth: viewport.width,
    lines: buckets.map((b) => {
      b.items.sort((a, c) => a.x - c.x);
      return {
        y: b.y,
        text: b.items.map((x) => x.str).join(' ').replace(/\s+/g, ' ').trim(),
      };
    }),
  };
}

/**
 * Crop a horizontal slice [topPdfY, bottomPdfY] from a rendered PDF page canvas
 * and return a compressed JPEG data URL (keeps localStorage/memory lightweight).
 */
function cropCanvasRegion(srcCanvas, page, topPdfY, bottomPdfY, scale, padTop = 8, padBottom = 10) {
  const viewport = page.getViewport({ scale });
  const [, topPx] = viewport.convertToViewportPoint(0, topPdfY);
  const [, bottomPx] = viewport.convertToViewportPoint(0, bottomPdfY);

  const yStartPx = Math.max(0, Math.floor(Math.min(topPx, bottomPx) - padTop * scale));
  const yEndPx = Math.min(srcCanvas.height, Math.ceil(Math.max(topPx, bottomPx) + padBottom * scale));
  const cropH = yEndPx - yStartPx;
  if (cropH < 18) return null;

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = srcCanvas.width;
  cropCanvas.height = cropH;
  const ctx = cropCanvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
  ctx.drawImage(srcCanvas, 0, yStartPx, srcCanvas.width, cropH, 0, 0, srcCanvas.width, cropH);
  const dataUrl = cropCanvas.toDataURL('image/jpeg', 0.92);
  cropCanvas.width = 0;
  cropCanvas.height = 0;
  return dataUrl;
}

/**
 * Fast, zero-OCR parser specifically for official NTA DigiLM Question Paper PDFs.
 * - Extracts all Question Numbers (1..150), Question IDs, and Option IDs.
 * - Deduplicates repeated copies (English + Hindi / duplicate English) by keeping the FIRST occurrence of each Question ID.
 * - Crops the exact embedded image slice (stem, formulas, tables, diagrams, options 1–4) from the PDF page.
 * - Links Comprehension Passages (e.g. 1–5, 46–50, 141–145, 146–150) with their cropped passage images.
 */
async function parseNtaDigiLmPaper(file, options = {}, existingPdf = null) {
  const { startPage = null, endPage = null, onProgress = null, signal = null } = options;
  const pdf =
    existingPdf ||
    (await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise);

  const firstPage = startPage ? Math.max(1, Math.min(pdf.numPages, Number(startPage))) : 1;
  const lastPage = endPage ? Math.max(firstPage, Math.min(pdf.numPages, Number(endPage))) : pdf.numPages;
  const totalPagesToProcess = lastPage - firstPage + 1;
  const startedAt = Date.now();

  if (onProgress) {
    onProgress({
      label: 'NTA DigiLM Image Crop',
      pageNumber: firstPage,
      currentPage: 0,
      totalPages: totalPagesToProcess,
      totalPdfPages: pdf.numPages,
      usingOcr: false,
      elapsedMs: 0,
      etaMs: null,
      ocrWorkers: 0,
    });
  }

  const seenQuestionIds = new Set();
  const seenPassageIds = new Set();
  const questions = [];
  const passages = {};

  const CROP_SCALE = 1.35;
  const qHeaderRe = /Question\s+Number\s*:\s*(\d{1,3})\s+Question\s+Id\s*:\s*(\d{6,14})/i;
  const compHeaderRe = /Question\s+Id\s*:\s*(\d{6,14})\s+Question\s+Type\s*:\s*COMPREHENSION/i;
  const compRangeRe = /Question\s+Numbers\s*:\s*\(?\s*(\d{1,3})\s*(?:to|[-–—])\s*(\d{1,3})\s*\)?/i;
  const optLineRe = /^(\d{8,14})\.\s*([1-4])$/;

  let pendingQuestion = null;

  for (let pageNum = firstPage; pageNum <= lastPage; pageNum++) {
    if (signal?.aborted) {
      const err = new Error('Parsing cancelled.');
      err.name = 'AbortError';
      throw err;
    }

    const page = await pdf.getPage(pageNum);
    const { pageHeight, lines } = await getPositionedLinesForPage(page);

    // Collect markers on this page
    const markers = [];
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      const qm = ln.text.match(qHeaderRe);
      if (qm) {
        markers.push({
          type: 'question',
          index: i,
          y: ln.y,
          qNo: parseInt(qm[1], 10),
          qid: qm[2],
        });
        continue;
      }
      const cm = ln.text.match(compHeaderRe);
      if (cm) {
        // Look ahead 4 lines for Question Numbers : (A to B) and save its exact Y coordinate
        let rangeStart = null;
        let rangeEnd = null;
        let rangeY = null;
        for (let k = i; k < Math.min(lines.length, i + 5); k++) {
          const rm = lines[k].text.match(compRangeRe);
          if (rm) {
            rangeStart = parseInt(rm[1], 10);
            rangeEnd = parseInt(rm[2], 10);
            rangeY = lines[k].y;
            break;
          }
        }
        markers.push({
          type: 'comprehension',
          index: i,
          y: ln.y,
          rangeY,
          qid: cm[1],
          rangeStart,
          rangeEnd,
        });
        continue;
      }
      if (/^Options\s*:/i.test(ln.text)) {
        markers.push({ type: 'options', index: i, y: ln.y });
      } else if (/^Sub\s+questions/i.test(ln.text)) {
        markers.push({ type: 'subquestions', index: i, y: ln.y });
      } else if (/^Correct\s+Marks\s*:/i.test(ln.text)) {
        markers.push({ type: 'correct_marks', index: i, y: ln.y });
      }
    }

    // Only render the page canvas if there is at least one un-seen item to crop on this page
    const needRender =
      pendingQuestion !== null ||
      markers.some((m) => m.type === 'question' && !seenQuestionIds.has(m.qid)) ||
      markers.some(
        (m) =>
          m.type === 'comprehension' &&
          m.rangeStart !== null &&
          !seenPassageIds.has(`P-${m.rangeStart}-${m.rangeEnd}`)
      );

    let canvas = null;
    try {
      if (needRender) {
        canvas = await renderPageToCanvas(page, CROP_SCALE);
      }

      // If previous page ended mid-question (between Correct Marks and Options), capture continuation slice!
      if (pendingQuestion && canvas) {
        const firstOpt = markers.find((m) => m.type === 'options');
        const nextQ = markers.find((m) => m.type === 'question');
        const endY = firstOpt ? firstOpt.y + 12 : nextQ ? nextQ.y + 14 : 24;
        const contImg = cropCanvasRegion(canvas, page, pageHeight - 20, endY, CROP_SCALE, 8, 12);
        if (contImg) {
          pendingQuestion.questionImages.push(contImg);
        }
        if (firstOpt) {
          const optIds = [];
          for (let j = firstOpt.index + 1; j < Math.min(lines.length, firstOpt.index + 6); j++) {
            const om = lines[j].text.match(optLineRe);
            if (om) optIds[parseInt(om[2], 10) - 1] = om[1];
          }
          if (optIds.filter(Boolean).length > 0) {
            pendingQuestion.optionIds = optIds;
          }
          pendingQuestion = null;
        } else if (nextQ) {
          pendingQuestion = null;
        }
      }

      // Walk markers in top-to-bottom order
      for (let mIdx = 0; mIdx < markers.length; mIdx++) {
        const m = markers[mIdx];

        if (m.type === 'comprehension' && m.rangeStart !== null && m.rangeEnd !== null) {
          const pid = `P-${m.rangeStart}-${m.rangeEnd}`;
          if (seenPassageIds.has(pid)) continue;
          seenPassageIds.add(pid);

          const nextSub = markers.slice(mIdx + 1).find((x) => x.type === 'subquestions' || x.type === 'question');
          // Tightly trim "Question Numbers : (A to B)" above and "Sub questions" below
          const topY = m.rangeY !== null && m.rangeY !== undefined ? m.rangeY - 5 : m.y - 26;
          const bottomY = nextSub ? nextSub.y + 16 : 20;
          const imgUrl = canvas ? cropCanvasRegion(canvas, page, topY, bottomY, CROP_SCALE, 10, 12) : null;
          const knownMeta = KNOWN_PASSAGE_RANGES.find(
            (r) => r.start === m.rangeStart && r.end === m.rangeEnd
          );

          passages[pid] = {
            id: pid,
            rangeStart: m.rangeStart,
            rangeEnd: m.rangeEnd,
            title: knownMeta ? knownMeta.label : `Passage (Q.${m.rangeStart}–${m.rangeEnd})`,
            text: imgUrl ? '' : `Comprehension Passage for Q.${m.rangeStart}–${m.rangeEnd} (PDF p.${pageNum})`,
            imageUrl: imgUrl,
            pageNumber: pageNum,
          };
          continue;
        }

        if (m.type === 'question') {
          if (seenQuestionIds.has(m.qid)) continue;
          seenQuestionIds.add(m.qid);

          // Find Correct Marks line right after header (start strictly below its descenders)
          const cm = markers.slice(mIdx + 1).find((x) => x.type === 'correct_marks');
          const topY = cm && cm.y < m.y ? cm.y - 12 : m.y - 28;

          // Find matching Options : line on this page
          const opt = markers.slice(mIdx + 1).find((x) => x.type === 'options' || x.type === 'question');
          const endsOnThisPage = opt && opt.type === 'options';
          const bottomY = endsOnThisPage ? opt.y + 14 : 20;
          const imgUrl = canvas ? cropCanvasRegion(canvas, page, topY, bottomY, CROP_SCALE, 10, 12) : null;

          const optionIds = [];
          if (endsOnThisPage) {
            for (let j = opt.index + 1; j < Math.min(lines.length, opt.index + 6); j++) {
              const om = lines[j].text.match(optLineRe);
              if (om) optionIds[parseInt(om[2], 10) - 1] = om[1];
            }
          }

          const qObj = {
            questionNumber: m.qNo,
            questionId: m.qid,
            paper: getPaperForQuestion(m.qNo),
            text: `Question ${m.qNo} (see embedded question image)`,
            options: {
              A: 'Option 1',
              B: 'Option 2',
              C: 'Option 3',
              D: 'Option 4',
            },
            optionIds,
            detectedOptionCount: 4,
            pageNumber: pageNum,
            passageId: null,
            questionImages: imgUrl ? [imgUrl] : [],
            isImageQuestion: true,
          };

          questions.push(qObj);
          pendingQuestion = endsOnThisPage ? null : qObj;
        }
      }
    } finally {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    }

    if (onProgress) {
      const done = pageNum - firstPage + 1;
      const elapsedMs = Date.now() - startedAt;
      const etaMs = done >= 2 ? Math.round((elapsedMs / done) * (totalPagesToProcess - done)) : null;
      onProgress({
        label: 'NTA DigiLM Image Crop',
        pageNumber: pageNum,
        currentPage: done,
        totalPages: totalPagesToProcess,
        totalPdfPages: pdf.numPages,
        usingOcr: false,
        elapsedMs,
        etaMs,
        ocrWorkers: 0,
      });
    }
  }

  // Link every question to its shared passageId
  for (const q of questions) {
    q.passageId = findPassageIdForQuestion(q.questionNumber, passages);
  }

  // Sort strictly by Q.1..Q.150
  questions.sort((a, b) => a.questionNumber - b.questionNumber);

  return {
    questions,
    passages,
    meta: {
      totalPdfPages: pdf.numPages,
      pagesParsed: totalPagesToProcess,
      lowDensityPages: [],
      mode: 'nta_digilm_image_crop',
    },
  };
}

/**
 * Parse a UGC NET question paper PDF using coordinate-based reading order,
 * noise de-duplication, anchored question boundaries (Q.1..Q.150),
 * Question ID extraction, and shared comprehension passage detection.
 *
 * Automatically detects official NTA DigiLM PDFs (where stems/options are embedded
 * images between "Correct Marks" and "Options :") and crops them directly with ZERO OCR delay.
 */
export async function parseQuestionPaper(file, options = {}) {
  const { pdf, cleanup } = await openPdfDocument(file);

  try {
    // Fast probe of first 6 pages to detect official NTA DigiLM layout without re-opening the PDF
    const probeLimit = Math.min(pdf.numPages, (Number(options.startPage) || 1) + 5);
    const probePages = [];
    for (let p = Number(options.startPage) || 1; p <= probeLimit; p++) {
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      probePages.push({
        pageNumber: p,
        lines: reconstructReadingOrder(content.items, viewport.width),
      });
    }

    if (isNtaResponseSheet(probePages)) {
      return await parseNtaResponseSheet(file, options, pdf);
    }

    // For DigiLM CBT PDFs, prefer normal text/OCR extraction when OCR is enabled
    // so question stems/options are captured as text (image-crop mode keeps IDs but not text).
    const preferOcrText = options.enableOcr !== false;
    if (isNtaDigiLmPaper(probePages) && !preferOcrText) {
      return await parseNtaDigiLmPaper(file, options, pdf);
    }
    if (isNtaDigiLmPaper(probePages) && preferOcrText) {
      console.info('[Parser] DigiLM PDF detected; using OCR text extraction for exact question text.');
    }
  } finally {
    cleanup();
  }

  const extracted = await extractPdfPages(file, {
    ...options,
    label: 'Paper PDF',
    captureSnapshots: true,
  });
  const cleanedLines = cleanNoiseLines(extracted.pages);
  const passages = detectPassagesFromLines(cleanedLines);

  // Tolerate OCR noise: standalone "Q.1" lines, "Q.No. 1", "Question 1", "O.1", "Q,1", "12 ."
  const qStartExplicit =
    /^\s*(?:Question|Q\.?\s*No\.?|SubQuestion\s*No\.?)\s*[:\-.]?\s*(\d{1,3})\s*[.):\-]?(?:\s+(.*))?$/i;
  const qStartPrefix =
    /^\s*[QO०]\s*[.,:]?\s*(\d{1,3})\s*[.):\-]?(?:\s+(.*))?$/i;
  const qStartDotParen = /^\s*(\d{1,3})\s*[.)](?:\s+(.*))?$/;

  const blocks = [];
  let current = null;

  for (const { line, pageNumber } of cleanedLines) {
    const mExplicit = line.match(qStartExplicit);
    const mPrefix = !mExplicit ? line.match(qStartPrefix) : null;
    let mDot = !mExplicit && !mPrefix ? line.match(qStartDotParen) : null;
    if (mDot) {
      const n = parseInt(mDot[1], 10);
      // 1-4 are almost always option labels, not question numbers.
      if (n >= 1 && n <= 4) mDot = null;
    }
    const match = mExplicit || mPrefix || mDot;

    if (match) {
      const qNum = parseInt(match[1], 10);
      const rest = (match[2] || '').trim();
      const isExplicit = Boolean(mExplicit || mPrefix);
      // Avoid confusing option lines 1)–4) inside an active question with a new question
      const looksLikeOptionReset =
        !isExplicit &&
        current &&
        qNum <= 4 &&
        current.questionNumber > 4;
      // NTA answer-grid noise like "2.2", "3.3", "4.4" (dot form where remainder is just the same/small digit)
      const looksLikeAnswerGridNoise = !isExplicit && /^[1-4]$/.test(rest) && qNum <= 4;
      const isSequentialOrExplicit =
        isExplicit ||
        !current ||
        (!looksLikeOptionReset && qNum >= current.questionNumber);

      // Anchor to plausible question numbers (avoids year numbers like 2024.)
      if (!looksLikeAnswerGridNoise && qNum >= 1 && qNum <= MAX_QUESTION_NUMBER && isSequentialOrExplicit) {
        if (current) blocks.push(current);
        current = {
          questionNumber: qNum,
          pageNumber,
          lines: rest ? [rest] : [],
        };
        continue;
      }
    }
    if (current) {
      current.lines.push(line);
    }
  }
  if (current) blocks.push(current);

  const parsedQuestions = blocks.map((block) => {
    const blockText = block.lines.join('\n').trim();
    const questionId = extractQuestionId(blockText);
    const { questionText, options: opts, detectedOptionCount } =
      parseOptionsFromBlock(blockText);
    const passageId = findPassageIdForQuestion(block.questionNumber, passages);

    return {
      questionNumber: block.questionNumber,
      questionId,
      paper: getPaperForQuestion(block.questionNumber),
      text: questionText,
      options: opts,
      detectedOptionCount,
      pageNumber: block.pageNumber,
      passageId,
    };
  });
  const questionByNumber = new Map();
  for (const question of parsedQuestions) {
    const previous = questionByNumber.get(question.questionNumber);
    const quality = (candidate) =>
      candidate.text.length +
      OPTION_KEYS.filter((key) => candidate.options[key]).length * 50 +
      (candidate.questionId ? 10 : 0);
    if (!previous || quality(question) > quality(previous)) {
      questionByNumber.set(question.questionNumber, question);
    }
  }
  const questions = Array.from(questionByNumber.values()).sort(
    (a, b) => a.questionNumber - b.questionNumber
  );

  return {
    questions,
    passages,
    meta: {
      totalPdfPages: extracted.totalPdfPages,
      pagesParsed: extracted.pagesParsed,
      lowDensityPages: extracted.lowDensityPages,
    },
  };
}

/**
 * Parse an Answer Key PDF into:
 * - byQuestionId: { [questionId]: { acceptedOptions: number[], dropped?: boolean } }
 * - byQuestionNo: { [qNo]: { acceptedOptions: number[], dropped?: boolean } }
 *
 * Supports multi-option official keys (e.g. "60 | 1, 3", "Q61: A & C", "73: 2/4", "DROP").
 */
export async function parseAnswerKey(file, options = {}) {
  const extracted = await extractPdfPages(file, {
    ...options,
    label: 'Answer Key PDF',
  });
  const cleanedLines = cleanNoiseLines(extracted.pages);

  const byQuestionId = {};
  const byQuestionNo = {};

  // Match Question ID -> Answer ID / option(s) (e.g., "9561771234  1, 3" or "9561771234  DROP")
  const qidLineRegex =
    /\b([A-Z]{0,3}\d{6,12})\s*[:\-–—|\s]\s*(DROP|ALL|[1-4A-D](?:\s*[,/&]\s*[1-4A-D])*)\b/gi;

  // Match Q.No -> single or multi option(s)
  const quotedRegex =
    /"(\d{1,3})"\s*[,;\s]\s*"\(?([A-Da-d1-4](?:\s*[,/&]\s*[A-Da-d1-4])*)\)?\"/g;
  const qPrefixRegex =
    /\bQ\.?\s*(\d{1,3})\s*(?:[:\-–—|]|→|->|=>)?\s*\(?([A-Da-d1-4](?:\s*[,/&]\s*[A-Da-d1-4])*|DROP)\)?(?=\s|$|[,;])/gi;
  const delimitedRegex =
    /(?:^|[\s,;])(\d{1,3})\s*(?:[.):|\-–—]|→|->|=>)\s*\(?([A-Da-d1-4](?:\s*[,/&]\s*[A-Da-d1-4])*|DROP)\)?(?=\s|$|[,;])/gi;
  const spacedTableRegex =
    /(?:^|\s)(\d{1,3})\s+\(?([A-Da-d1-4])\)?(?=\s|$)/g;

  const parseValue = (rawVal) => {
    if (/^(drop|all)$/i.test(rawVal.trim())) {
      return { acceptedOptions: [1, 2, 3, 4], dropped: true };
    }
    const acceptedOptions = normalizeAcceptedOptions(rawVal);
    return acceptedOptions.length > 0 ? { acceptedOptions, dropped: false } : null;
  };

  for (const { line } of cleanedLines) {
    if (/^(q\.?\s*no|question|ans|answer|key|sr\.?\s*no)/i.test(line) && !/\d/.test(line)) {
      continue;
    }

    // 1. Check Question ID pairs first
    qidLineRegex.lastIndex = 0;
    let qidMatch;
    let matchedQid = false;
    while ((qidMatch = qidLineRegex.exec(line)) !== null) {
      const qid = qidMatch[1];
      const parsed = parseValue(qidMatch[2]);
      if (parsed && !(qid in byQuestionId)) {
        byQuestionId[qid] = parsed;
        matchedQid = true;
      }
    }
    if (matchedQid) continue;

    // 2. Check question number pairs (multi-option aware)
    for (const regex of [quotedRegex, qPrefixRegex, delimitedRegex, spacedTableRegex]) {
      regex.lastIndex = 0;
      let match;
      let foundOnLine = false;
      while ((match = regex.exec(line)) !== null) {
        const qNum = parseInt(match[1], 10);
        const parsed = parseValue(match[2]);
        if (!Number.isNaN(qNum) && qNum >= 1 && qNum <= MAX_QUESTION_NUMBER && parsed) {
          if (!(qNum in byQuestionNo)) {
            byQuestionNo[qNum] = parsed;
          }
          foundOnLine = true;
        }
      }
      if (foundOnLine) break;
    }
  }

  return {
    byQuestionId,
    byQuestionNo,
    pagesParsed: extracted.pagesParsed,
    lowDensityPages: extracted.lowDensityPages,
  };
}

/**
 * Compute status for a preview/diagnostic question row:
 * - 'needs_review' if fewer than 2 non-empty options or stem is empty/very short (< 12 chars)
 * - 'answer_missing' if no accepted option key matched ("Key Pending")
 * - 'ok' otherwise
 */
export function computeRowStatus(row) {
  const nonEmptyOptions = OPTION_KEYS.filter(
    (k) =>
      row.options &&
      typeof row.options[k] === 'string' &&
      row.options[k].trim().length > 0
  ).length;

  if (nonEmptyOptions < 2 || !row.text || row.text.trim().length < 12) {
    return 'needs_review';
  }

  const accepted = normalizeAcceptedOptions(
    row.acceptedOptions && row.acceptedOptions.length > 0
      ? row.acceptedOptions
      : row.answer
  );
  if (accepted.length === 0 && !row.dropped) {
    return 'answer_missing';
  }
  return 'ok';
}

/**
 * Merge parsed questions with the Answer Key map.
 * Matches by Question ID FIRST, then falls back to qNo.
 * Produces rich Parse Diagnostics (missing qNos in 1..150, short questions, low-density pages, passages).
 */
export function mergeQuestionsAndKey(questions, answerKeyData, paperMeta = {}, passages = {}) {
  const byQuestionId = answerKeyData?.byQuestionId || {};
  const byQuestionNo = answerKeyData?.byQuestionNo || answerKeyData || {};

  let matchedAnswers = 0;
  let matchedByQid = 0;
  let matchedByQNo = 0;
  let needsReview = 0;
  let answerMissing = 0;

  const seenQNos = new Set();

  const rows = questions.map((q, idx) => {
    seenQNos.add(q.questionNumber);

    let keyEntry = null;
    let matchSource = 'none';

    const questionIdKey = q.questionId
      ? Object.keys(byQuestionId).find(
          (key) => key.toLowerCase() === q.questionId.toLowerCase()
        )
      : null;
    if (questionIdKey && byQuestionId[questionIdKey]) {
      keyEntry = byQuestionId[questionIdKey];
      matchSource = 'qid';
      matchedByQid++;
    } else if (byQuestionNo[q.questionNumber]) {
      const raw = byQuestionNo[q.questionNumber];
      keyEntry =
        typeof raw === 'string'
          ? { acceptedOptions: normalizeAcceptedOptions(raw), dropped: false }
          : raw;
      matchSource = 'qNo';
      matchedByQNo++;
    }

    const acceptedOptions = keyEntry ? keyEntry.acceptedOptions || [] : [];
    const dropped = !!(keyEntry && keyEntry.dropped);
    const primaryAnswer =
      acceptedOptions.length > 0 ? OPTION_KEYS[acceptedOptions[0] - 1] : '';

    const row = {
      id: `preview-${Date.now()}-${idx}-${q.questionNumber}`,
      questionNumber: q.questionNumber,
      questionId: q.questionId || '',
      paper: getPaperForQuestion(q.questionNumber),
      passageId: q.passageId || null,
      pageNumber: q.pageNumber || null,
      text: q.text || '',
      options: {
        A: q.options?.A || '',
        B: q.options?.B || '',
        C: q.options?.C || '',
        D: q.options?.D || '',
      },
      optionIds: q.optionIds || [],
      questionImages: q.questionImages || [],
      isImageQuestion: !!q.isImageQuestion,
      answer: primaryAnswer,
      acceptedOptions,
      dropped,
      matchSource,
      topic: '',
    };

    row.status = computeRowStatus(row);

    if (acceptedOptions.length > 0 || dropped) matchedAnswers++;
    if (row.status === 'needs_review') needsReview++;
    else if (row.status === 'answer_missing') answerMissing++;

    return row;
  });

  // Compute missing question numbers out of 1..maxDetected (or 0 when unknown)
  const detectedMax = Math.max(0, ...Array.from(seenQNos).map((n) => Number(n) || 0));
  const targetCount = detectedMax > 0 ? detectedMax : 0;
  const missingQuestionNumbers = [];
  for (let n = 1; n <= targetCount; n++) {
    if (!seenQNos.has(n)) missingQuestionNumbers.push(n);
  }

  const shortQuestions = rows.filter((r) => r.text.trim().length < 20 || r.status === 'needs_review');

  const stats = {
    totalDetected: questions.length,
    uniqueQuestionCount: new Set(questions.map((q) => q.questionNumber)).size,
    targetCount,
    matchedAnswers,
    matchedByQid,
    matchedByQNo,
    needsReview,
    answerMissing,
    missingQuestionNumbers,
    shortQuestionCount: shortQuestions.length,
    pagesParsed: paperMeta.pagesParsed || 0,
    totalPdfPages: paperMeta.totalPdfPages || 0,
    lowDensityPages: paperMeta.lowDensityPages || [],
    passageCount: Object.keys(passages || {}).length,
  };

  return { rows, passages, stats };
}
