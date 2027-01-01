#!/usr/bin/env python3
"""
Optional Python fallback parser for NTA UGC NET PDFs (Paper + Answer Key).
Uses PyMuPDF (fitz) if installed, falling back to pdfplumber.

Usage:
    pip install pymupdf pdfplumber
    python scripts/parse_pdf_pymupdf.py --paper paper.pdf --key answer_key.pdf --out parsed.json

The output JSON can be imported directly on the Upload page via "Import JSON (Python Fallback)".
"""

import argparse
import json
import re
import sys
from pathlib import Path

OPTION_KEYS = ["A", "B", "C", "D"]
NUM_TO_LETTER = {"1": "A", "2": "B", "3": "C", "4": "D"}
LETTER_TO_NUM = {"A": 1, "B": 2, "C": 3, "D": 4}
LOW_TEXT_CHAR_THRESHOLD = 80


def extract_pages(pdf_path: str):
    """Extract text page by page with coordinates using PyMuPDF, or pdfplumber."""
    try:
        import fitz  # PyMuPDF

        doc = fitz.open(pdf_path)
        pages = []
        low_density = []
        for idx, page in enumerate(doc, start=1):
            positioned = []
            for block in (page.get_text("dict") or {}).get("blocks", []):
                if block.get("type") != 0:
                    continue
                for line in block.get("lines", []):
                    spans = line.get("spans", [])
                    text = "".join(span.get("text", "") for span in spans).strip()
                    if text:
                        bbox = line.get("bbox", [0, 0, 0, 0])
                        positioned.append((bbox[0], bbox[1], bbox[2], text))
            lines = _reconstruct_positioned_lines(positioned, page.rect.width)
            raw_len = len(" ".join(lines))
            if raw_len < LOW_TEXT_CHAR_THRESHOLD or len(lines) < 5:
                low_density.append({"pageNumber": idx, "charCount": raw_len, "ocrApplied": False})
            pages.append({"pageNumber": idx, "lines": lines})
        return pages, len(doc), low_density
    except ImportError:
        pass

    try:
        import pdfplumber

        pages = []
        low_density = []
        with pdfplumber.open(pdf_path) as pdf:
            total = len(pdf.pages)
            for idx, page in enumerate(pdf.pages, start=1):
                words = page.extract_words() or []
                positioned = []
                by_line = {}
                for word in words:
                    y = round(float(word.get("top", 0)) / 3.5) * 3.5
                    by_line.setdefault(y, []).append(word)
                for y, line_words in by_line.items():
                    line_words.sort(key=lambda word: float(word.get("x0", 0)))
                    text = " ".join(word.get("text", "") for word in line_words).strip()
                    if text:
                        positioned.append((
                            float(line_words[0].get("x0", 0)),
                            y,
                            float(line_words[-1].get("x1", 0)),
                            text,
                        ))
                lines = _reconstruct_positioned_lines(positioned, float(page.width))
                raw_len = len(" ".join(lines))
                if raw_len < LOW_TEXT_CHAR_THRESHOLD or len(lines) < 5:
                    low_density.append({"pageNumber": idx, "charCount": raw_len, "ocrApplied": False})
                pages.append({"pageNumber": idx, "lines": lines})
        return pages, total, low_density
    except ImportError:
        print(
            "Error: Neither PyMuPDF (fitz) nor pdfplumber is installed.\n"
            "Install with: pip install pymupdf pdfplumber",
            file=sys.stderr,
        )
        sys.exit(1)


def _reconstruct_positioned_lines(items, page_width: float):
    """Sort coordinate-bearing text lines, reading columns top-to-bottom."""
    if not items:
        return []

    center = page_width / 2
    gutter = max(12, page_width * 0.03)
    left = [item for item in items if item[2] < center - gutter]
    right = [item for item in items if item[0] > center + gutter]
    crossing = [
        item for item in items
        if item[0] < center - gutter and item[2] > center + gutter
    ]
    two_columns = (
        len(left) >= 12
        and len(right) >= 12
        and len(crossing) <= min(len(left), len(right)) * 0.12
    )

    def ordered_lines(subset):
        return [
            item[3]
            for item in sorted(subset, key=lambda item: (item[1], item[0]))
        ]

    if two_columns:
        left_items = [item for item in items if (item[0] + item[2]) / 2 < center]
        right_items = [item for item in items if (item[0] + item[2]) / 2 >= center]
        return ordered_lines(left_items) + ordered_lines(right_items)
    return ordered_lines(items)


def normalize_option_numbers(raw: str):
    nums = []
    for part in re.split(r"[\s,;/&]+", raw.strip()):
        tok = part.strip("()").upper()
        if tok in LETTER_TO_NUM:
            nums.append(LETTER_TO_NUM[tok])
        elif tok in NUM_TO_LETTER:
            nums.append(int(tok))
    return sorted(set(nums))


def clean_lines(pages):
    freq = {}
    if len(pages) >= 3:
        for p in pages:
            for ln in set(x.lower() for x in p["lines"]):
                if 4 <= len(ln) <= 120:
                    freq[ln] = freq.get(ln, 0) + 1
    threshold = max(3, (len(pages) + 1) // 2)
    repeated = {ln for ln, c in freq.items() if c >= threshold}

    url_re = re.compile(r"(?:https?://|www\.)\S+", re.I)
    page_re = re.compile(r"^page\s*\d+(\s*(of|/)\s*\d+)?$", re.I)

    out = []
    for p in pages:
        for raw in p["lines"]:
            ln = url_re.sub("", raw).strip()
            if not ln or page_re.match(ln) or ln.lower() in repeated:
                continue
            out.append((p["pageNumber"], ln))
    return out


def parse_paper(pdf_path: str):
    pages, total_pages, low_density = extract_pages(pdf_path)
    lines = clean_lines(pages)

    q_prefix = re.compile(r"^\s*Q\.?\s*(\d{1,3})[.)]?\s+(.*)$", re.I)
    q_num_re = re.compile(r"^\s*(\d{1,3})[.)]\s+(.*)$")
    qid_re = re.compile(r"(?:Question\s*ID|Q\.?\s*ID|QID)\s*[:\-]?\s*([A-Z0-9]{4,20})", re.I)
    range_re = re.compile(
        r"(?:questions?|directions?|comprehension|passage)[^.\n]{0,40}?\bQ?\.?\s*[\[(]?\s*(\d{1,3})\s*(?:[-–—]|to)\s*Q?\.?\s*[\[(]?\s*(\d{1,3})\s*[\])]?\b",
        re.I,
    )

    passages = {}
    for i, (pg, ln) in enumerate(lines):
        m = range_re.search(ln)
        if not m:
            continue
        start, end = int(m.group(1)), int(m.group(2))
        if 1 <= start <= end <= 150 and end - start <= 10:
            p_lines = [ln]
            for j in range(i + 1, min(len(lines), i + 25)):
                if q_prefix.match(lines[j][1]) or q_num_re.match(lines[j][1]):
                    break
                p_lines.append(lines[j][1])
            pid = f"P-{start}-{end}"
            passages[pid] = {
                "id": pid,
                "rangeStart": start,
                "rangeEnd": end,
                "title": f"Passage (Q.{start}–{end})",
                "text": "\n".join(p_lines),
                "pageNumber": pg,
            }

    blocks = []
    cur = None
    for pg, ln in lines:
        m = q_prefix.match(ln) or q_num_re.match(ln)
        if m:
            q_no = int(m.group(1))
            if 1 <= q_no <= 150:
                if cur:
                    blocks.append(cur)
                cur = {"questionNumber": q_no, "pageNumber": pg, "lines": [m.group(2)]}
                continue
        if cur:
            cur["lines"].append(ln)
    if cur:
        blocks.append(cur)

    opt_re = re.compile(r"(?:^|\s)\(\s*([1-4A-Da-d])\s*\)\s*")
    questions = []
    for b in blocks:
        full_text = "\n".join(b["lines"])
        qid_m = qid_re.search(full_text)
        qid = qid_m.group(1) if qid_m else ""

        matches = list(opt_re.finditer(full_text))
        opts = {"A": "", "B": "", "C": "", "D": ""}
        if matches:
            stem = full_text[: matches[0].start()].strip()
            for idx, om in enumerate(matches[:4]):
                raw_lbl = om.group(1).upper()
                lbl = NUM_TO_LETTER.get(raw_lbl, raw_lbl)
                end_pos = matches[idx + 1].start() if idx + 1 < len(matches) else len(full_text)
                if lbl in opts:
                    opts[lbl] = re.sub(r"\s+", " ", full_text[om.end() : end_pos]).strip()
        else:
            stem = re.sub(r"\s+", " ", full_text).strip()

        passage_id = None
        for pid, pinfo in passages.items():
            if pinfo["rangeStart"] <= b["questionNumber"] <= pinfo["rangeEnd"]:
                passage_id = pid
                break

        questions.append(
            {
                "questionNumber": b["questionNumber"],
                "questionId": qid,
                "paper": 2 if b["questionNumber"] >= 51 else 1,
                "passageId": passage_id,
                "pageNumber": b["pageNumber"],
                "text": stem,
                "options": opts,
            }
        )

    return questions, passages, {
        "totalPdfPages": total_pages,
        "pagesParsed": len(pages),
        "lowDensityPages": low_density,
    }


def parse_key(pdf_path: str):
    pages, _, _ = extract_pages(pdf_path)
    lines = clean_lines(pages)
    by_qid = {}
    by_qno = {}

    qid_re = re.compile(r"\b([A-Z]{0,3}\d{6,12})\s*[:\-–—|\s]\s*(DROP|ALL|[1-4A-D](?:\s*[,/&]\s*[1-4A-D])*)\b", re.I)
    qno_re = re.compile(r"(?:^|\s)Q?\.?\s*(\d{1,3})\s*(?:[.):|\-–—]|→|->|=>)?\s*\(?([1-4A-D](?:\s*[,/&]\s*[1-4A-D])*|DROP)\)?(?=\s|$)", re.I)

    for _, ln in lines:
        qm = qid_re.search(ln)
        if qm:
            val = qm.group(2).upper()
            by_qid[qm.group(1)] = {
                "acceptedOptions": [1, 2, 3, 4] if val in ("DROP", "ALL") else normalize_option_numbers(val),
                "dropped": val in ("DROP", "ALL"),
            }
            continue
        for nm in qno_re.finditer(ln):
            qno = int(nm.group(1))
            if 1 <= qno <= 150 and qno not in by_qno:
                val = nm.group(2).upper()
                by_qno[str(qno)] = {
                    "acceptedOptions": [1, 2, 3, 4] if val in ("DROP", "ALL") else normalize_option_numbers(val),
                    "dropped": val in ("DROP", "ALL"),
                }

    return {"byQuestionId": by_qid, "byQuestionNo": by_qno}


def main():
    parser = argparse.ArgumentParser(description="Parse UGC NET PDFs to JSON for the web app.")
    parser.add_argument("--paper", required=True, help="Path to PYQ paper PDF")
    parser.add_argument("--key", required=True, help="Path to Answer Key PDF")
    parser.add_argument("--out", default="ugc_net_parsed.json", help="Output JSON file path")
    args = parser.parse_args()

    questions, passages, meta = parse_paper(args.paper)
    answer_key = parse_key(args.key)

    payload = {
        "questions": questions,
        "passages": passages,
        "answerKeys": answer_key,
        "meta": meta,
    }
    Path(args.out).write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {len(questions)} questions and {len(passages)} passages to {args.out}")


if __name__ == "__main__":
    main()
