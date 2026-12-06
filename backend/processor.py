"""
DocuForge Core Document Processor
Handles placeholder extraction, run-preserving DOCX replacements,
document preview generation, PDF-to-DOCX and DOCX-to-PDF conversion,
image/signature embedding, formatters, and realistic PDF rendering.
"""

import os
import re
import copy
import shutil
import base64
import zipfile
import datetime
import tempfile
from typing import Dict, List, Any, Optional
import docx
from docx.shared import Inches, Pt, RGBColor
from docx.text.paragraph import Paragraph
import pymupdf

# Windows COM for Word native PDF export
try:
    import pythoncom
    import win32com.client
    HAS_WIN32COM = True
except ImportError:
    HAS_WIN32COM = False


def get_safe_header_footer_paragraphs(doc) -> List[Any]:
    """
    Safely retrieves paragraphs from headers and footers ONLY if header/footer parts
    already exist in the document package relationships.

    Prevents python-docx from implicitly generating empty header/footer XML parts,
    which causes Microsoft Word to add top/bottom header margins and shift
    anchored letterheads and document content down into extra pages.
    """
    paragraphs = []
    try:
        for rel in doc.part.rels.values():
            if "header" in rel.reltype or "footer" in rel.reltype:
                target = rel.target_part
                for p_elem in target.element.xpath(".//w:p"):
                    paragraphs.append(Paragraph(p_elem, target))
    except Exception:
        pass
    return paragraphs


# ---------------------------------------------------------------------------
# Writable content slots & free-text insertion
# ---------------------------------------------------------------------------
# A "slot" is a place in the template body where the user can type free text:
#   * a stretch of blank paragraphs (the space a letterhead leaves for the body,
#     or the gap between "Dear Sir," and "Yours faithfully"),
#   * the very start / very end of the body when there is no blank gap there.
# Inserted text inherits the formatting Word itself would use when typing at
# that spot (the blank paragraph's properties and paragraph-mark font), so the
# result matches the template's fonts, sizes, indents and spacing.

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
XML_NS = "http://www.w3.org/XML/1998/namespace"


def _w(tag: str) -> str:
    return f"{{{W_NS}}}{tag}"


# Paragraph content that makes a text-less paragraph meaningful (logos, shapes,
# section breaks, page breaks, fields) - such paragraphs are never treated as
# blank space and are never removed.
_NON_BLANK_XPATH = (
    ".//w:drawing | .//w:pict | .//w:object | .//w:fldSimple | .//w:fldChar"
    " | .//w:sectPr | .//w:br[@w:type='page'] | .//w:footnoteReference"
    " | .//w:endnoteReference | .//w:sym | .//*[local-name()='AlternateContent']"
)

BODY_MARKER_WORDS = (
    "body", "content", "message", "letter", "main text", "text", "paragraph",
    "description", "details", "notes", "summary", "introduction", "write here",
    "insert text", "your text", "cover letter", "scope", "remarks", "comments",
)


def _local(el) -> str:
    tag = el.tag if isinstance(el.tag, str) else ""
    return tag.split("}", 1)[-1]


def _element_text(el) -> str:
    parts = []
    for node in el.iter():
        name = _local(node)
        if name == "t" and node.text:
            parts.append(node.text)
        elif name == "tab":
            parts.append("\t")
        elif name in ("br", "cr"):
            parts.append("\n")
    return "".join(parts)


def _is_blank_paragraph(el) -> bool:
    if _local(el) != "p":
        return False
    if _element_text(el).strip():
        return False
    return not el.xpath(_NON_BLANK_XPATH)


def _body_blocks(doc) -> List[Any]:
    """Top-level block elements of the main body (paragraphs, tables, content controls)."""
    return [
        child for child in doc.element.body.iterchildren()
        if _local(child) in ("p", "tbl", "sdt")
    ]


def _snippet(text: str, length: int = 34, from_end: bool = False) -> str:
    clean = " ".join(text.split())
    if len(clean) <= length:
        return clean
    return ("…" + clean[-length:].lstrip()) if from_end else (clean[:length].rstrip() + "…")


def _describe_block(el, from_end: bool) -> str:
    name = _local(el)
    if name == "tbl":
        return "the table"
    text = _element_text(el).strip()
    if text:
        return f"“{_snippet(text, from_end=from_end)}”"
    if el.xpath(".//w:drawing | .//w:pict | .//*[local-name()='AlternateContent']"):
        return "the logo / image"
    return "the section break"


def find_content_slots(doc) -> List[Dict[str, Any]]:
    """
    Finds every place in the body where free text can be inserted.
    Slot ids are derived from block positions in the *original* template, so the
    frontend can send `{slot_id: text}` and the backend re-resolves them.
    Each returned slot also carries private element references (keys starting with
    '_') used when applying insertions to this same `doc` instance.
    """
    blocks = _body_blocks(doc)
    has_text = any(_element_text(b).strip() for b in blocks)
    slots: List[Dict[str, Any]] = []

    i = 0
    n = len(blocks)
    while i < n:
        if not _is_blank_paragraph(blocks[i]):
            i += 1
            continue
        start = i
        while i < n and _is_blank_paragraph(blocks[i]):
            i += 1
        gap = blocks[start:i]
        prev_el = blocks[start - 1] if start > 0 else None
        next_el = blocks[i] if i < n else None

        if not has_text:
            label = "Document body"
            hint = "Blank template — your text becomes the body of the document."
        elif prev_el is not None and next_el is not None:
            label = f"Between {_describe_block(prev_el, True)} and {_describe_block(next_el, False)}"
            hint = f"{len(gap)} blank line{'s' if len(gap) != 1 else ''} in the template"
        elif prev_el is not None:
            label = f"After {_describe_block(prev_el, True)} (end of document)"
            hint = f"{len(gap)} blank line{'s' if len(gap) != 1 else ''} at the end"
        elif next_el is not None:
            label = f"Before {_describe_block(next_el, False)} (top of document)"
            hint = f"{len(gap)} blank line{'s' if len(gap) != 1 else ''} at the top"
        else:
            label = "Document body"
            hint = "Blank template — your text becomes the body of the document."

        slots.append({
            "id": f"gap-{start}",
            "kind": "gap",
            "label": label,
            "hint": hint,
            "blank_lines": len(gap),
            "position": start,
            "_gap": gap,
            "_prev": prev_el,
            "_next": next_el,
        })

    if blocks and not _is_blank_paragraph(blocks[0]):
        slots.insert(0, {
            "id": "start",
            "kind": "start",
            "label": f"Top of document (before {_describe_block(blocks[0], False)})",
            "hint": "Adds new paragraphs at the very beginning",
            "blank_lines": 0,
            "position": -1,
            "_gap": [],
            "_prev": None,
            "_next": blocks[0],
        })
    if not blocks or not _is_blank_paragraph(blocks[-1]):
        slots.append({
            "id": "end",
            "kind": "end",
            "label": (
                f"End of document (after {_describe_block(blocks[-1], True)})"
                if blocks else "Document body"
            ),
            "hint": "Adds new paragraphs after the last line",
            "blank_lines": 0,
            "position": len(blocks),
            "_gap": [],
            "_prev": blocks[-1] if blocks else None,
            "_next": None,
        })

    # Suggest the most obvious writing space: the biggest blank gap, else the end.
    gaps = [s for s in slots if s["kind"] == "gap"]
    primary = max(gaps, key=lambda s: s["blank_lines"]) if gaps else slots[-1] if slots else None
    for s in slots:
        s["primary"] = s is primary
    return slots


def public_slots(slots: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Strips private element references so slots can be returned as JSON."""
    return [{k: v for k, v in s.items() if not k.startswith("_")} for s in slots]


# --- Light markdown parsing -------------------------------------------------

_INLINE_TOKEN = re.compile(r"(\*\*[^*\n]+?\*\*|__[^_\n]+?__|\*[^*\n]+?\*|_[^_\n]+?_)")


def parse_inline_markup(line: str) -> List[Dict[str, Any]]:
    """Splits a line into spans honoring **bold**, __bold__, *italic* and _italic_."""
    spans = []
    pos = 0
    for m in _INLINE_TOKEN.finditer(line):
        token = m.group(0)
        # Avoid treating snake_case or arithmetic like 2*3*4 as markup.
        before = line[m.start() - 1] if m.start() > 0 else " "
        after = line[m.end()] if m.end() < len(line) else " "
        if before.isalnum() or after.isalnum():
            continue
        if m.start() > pos:
            spans.append({"text": line[pos:m.start()], "bold": False, "italic": False})
        if token.startswith("**") or token.startswith("__"):
            spans.append({"text": token[2:-2], "bold": True, "italic": False})
        else:
            spans.append({"text": token[1:-1], "bold": False, "italic": True})
        pos = m.end()
    if pos < len(line):
        spans.append({"text": line[pos:], "bold": False, "italic": False})
    return [s for s in spans if s["text"]]


def parse_content_blocks(text: str) -> List[Dict[str, Any]]:
    """
    Converts typed text into paragraph blocks. Every line is a paragraph and blank
    lines are kept, so what you type is what you get. Supported markup:
    '# ' / '## ' / '### ' headings, '- ' / '* ' / '• ' bullets, '1. ' numbered items.
    """
    lines = str(text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")
    while lines and not lines[0].strip():
        lines.pop(0)
    while lines and not lines[-1].strip():
        lines.pop()

    blocks = []
    for raw_line in lines:
        line = raw_line.rstrip()
        stripped = line.strip()
        if not stripped:
            blocks.append({"kind": "blank", "spans": []})
            continue
        m = re.match(r"^(#{1,3})\s+(.*)$", stripped)
        if m:
            blocks.append({"kind": f"h{len(m.group(1))}", "spans": parse_inline_markup(m.group(2))})
            continue
        m = re.match(r"^[-*•]\s+(.*)$", stripped)
        if m:
            blocks.append({"kind": "bullet", "marker": "•", "spans": parse_inline_markup(m.group(1))})
            continue
        m = re.match(r"^(\d{1,3}[.)])\s+(.*)$", stripped)
        if m:
            blocks.append({"kind": "number", "marker": m.group(1), "spans": parse_inline_markup(m.group(2))})
            continue
        blocks.append({"kind": "p", "spans": parse_inline_markup(line)})
    return blocks


# --- Building OpenXML paragraphs that match the template --------------------

def _first_text_run_rpr(p_el):
    for r in p_el.iter(_w("r")):
        if _element_text(r).strip():
            rpr = r.find(_w("rPr"))
            return copy.deepcopy(rpr) if rpr is not None else None
    return None


def _reference_formatting(ref_p, fallback_p=None):
    """
    Returns (pPr, rPr) templates for new paragraphs. Mirrors what Word does when you
    type into a paragraph: paragraph properties come from the paragraph itself and
    the font from its paragraph mark (or its first text run).
    """
    ppr = None
    rpr = None
    for candidate in (ref_p, fallback_p):
        if candidate is None or _local(candidate) != "p":
            continue
        if ppr is None:
            src = candidate.find(_w("pPr"))
            if src is not None:
                ppr = copy.deepcopy(src)
        if rpr is None:
            rpr = _first_text_run_rpr(candidate)
            if rpr is None:
                src_ppr = candidate.find(_w("pPr"))
                mark = src_ppr.find(_w("rPr")) if src_ppr is not None else None
                if mark is not None:
                    rpr = copy.deepcopy(mark)
                    rpr.tag = _w("rPr")
        if ppr is not None and rpr is not None:
            break

    if ppr is not None:
        spacing = ppr.find(_w("spacing"))
        if spacing is not None:
            if spacing.get(_w("lineRule")) == "exact":
                spacing.set(_w("lineRule"), "atLeast")
            # Space *before* belongs to the neighbouring paragraph's position on the
            # page, not to the body style; copying it would gap every typed line.
            for attr in ("before", "beforeLines", "beforeAutospacing"):
                spacing.attrib.pop(_w(attr), None)
        for tag in ("sectPr", "numPr", "pageBreakBefore", "framePr", "rPr", "pPrChange"):
            for child in ppr.findall(_w(tag)):
                ppr.remove(child)
        pstyle = ppr.find(_w("pStyle"))
        if pstyle is not None:
            style_id = (pstyle.get(_w("val")) or "").lower()
            if any(w in style_id for w in ("heading", "title", "list", "toc", "caption")):
                ppr.remove(pstyle)
    if rpr is not None:
        for tag in ("vanish", "specVanish", "webHidden", "rStyle", "rPrChange", "ins", "del",
                    "moveFrom", "moveTo", "b", "bCs", "i", "iCs", "u", "highlight"):
            for child in rpr.findall(_w(tag)):
                rpr.remove(child)
    return ppr, rpr


_PPR_ORDER = [
    "pStyle", "keepNext", "keepLines", "pageBreakBefore", "framePr", "widowControl", "numPr",
    "suppressLineNumbers", "pBdr", "shd", "tabs", "suppressAutoHyphens", "kinsoku", "wordWrap",
    "overflowPunct", "topLinePunct", "autoSpaceDE", "autoSpaceDN", "bidi", "adjustRightInd",
    "snapToGrid", "spacing", "ind", "contextualSpacing", "mirrorIndents", "suppressOverlap", "jc",
    "textDirection", "textAlignment", "textboxTightWrap", "outlineLvl", "divId", "cnfStyle",
    "rPr", "sectPr", "pPrChange",
]
_RPR_ORDER = [
    "rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike", "dstrike",
    "outline", "shadow", "emboss", "imprint", "noProof", "snapToGrid", "vanish", "webHidden",
    "color", "spacing", "w", "kern", "position", "sz", "szCs", "highlight", "u", "effect", "bdr",
    "shd", "fitText", "vertAlign", "rtl", "cs", "em", "lang", "eastAsianLayout", "specVanish", "oMath",
]


def _insert_ordered(parent, child, order: List[str]):
    """Inserts child where the OOXML schema expects it (Word rejects out-of-order props)."""
    name = _local(child)
    rank = order.index(name) if name in order else len(order)
    for i, existing in enumerate(parent):
        ex = _local(existing)
        if (order.index(ex) if ex in order else len(order)) > rank:
            parent.insert(i, child)
            return
    parent.append(child)


def _insert_ppr_child(ppr, child):
    _insert_ordered(ppr, child, _PPR_ORDER)


def _set_on_off(rpr, tag: str):
    if rpr.find(_w(tag)) is None:
        _insert_ordered(rpr, rpr.makeelement(_w(tag), {}), _RPR_ORDER)


def _make_run(parent, span: Dict[str, Any], base_rpr, extra_bold=False, size_half_points=None):
    r = parent.makeelement(_w("r"), {})
    rpr = copy.deepcopy(base_rpr) if base_rpr is not None else r.makeelement(_w("rPr"), {})
    if span.get("bold") or extra_bold:
        _set_on_off(rpr, "b")
        _set_on_off(rpr, "bCs")
    if span.get("italic"):
        _set_on_off(rpr, "i")
        _set_on_off(rpr, "iCs")
    if size_half_points:
        for tag in ("sz", "szCs"):
            for old in rpr.findall(_w(tag)):
                rpr.remove(old)
            _insert_ordered(rpr, rpr.makeelement(_w(tag), {_w("val"): str(size_half_points)}), _RPR_ORDER)
    if len(rpr):
        r.append(rpr)
    pieces = re.split(r"(\t)", span["text"])
    for piece in pieces:
        if piece == "\t":
            r.append(r.makeelement(_w("tab"), {}))
        elif piece:
            t = r.makeelement(_w("t"), {})
            t.text = piece
            t.set(f"{{{XML_NS}}}space", "preserve")
            r.append(t)
    return r


def _base_size_half_points(rpr, doc) -> int:
    if rpr is not None:
        sz = rpr.find(_w("sz"))
        if sz is not None and (sz.get(_w("val")) or "").isdigit():
            return int(sz.get(_w("val")))
    try:
        size = doc.styles["Normal"].font.size
        if size:
            return int(size.pt * 2)
    except Exception:
        pass
    return 22  # 11pt


def build_content_paragraphs(text: str, ref_p, doc, fallback_p=None) -> List[Any]:
    """Turns typed text into <w:p> elements formatted like the reference paragraph."""
    blocks = parse_content_blocks(text)
    if not blocks:
        return []
    ppr_tpl, rpr_tpl = _reference_formatting(ref_p, fallback_p)
    body = doc.element.body
    base_size = _base_size_half_points(rpr_tpl, doc)

    paragraphs = []
    for block in blocks:
        p = body.makeelement(_w("p"), {})
        ppr = copy.deepcopy(ppr_tpl) if ppr_tpl is not None else p.makeelement(_w("pPr"), {})
        kind = block["kind"]

        if kind in ("bullet", "number"):
            base_left = 0
            for old in ppr.findall(_w("ind")):
                val = old.get(_w("left")) or old.get(_w("start")) or "0"
                base_left = int(val) if val.lstrip("-").isdigit() else 0
                ppr.remove(old)
            # Hang the marker 0.25" past the template's own left indent.
            _insert_ppr_child(ppr, ppr.makeelement(
                _w("ind"), {_w("left"): str(base_left + 720), _w("hanging"): "360"}))
        if kind.startswith("h") and ppr.find(_w("keepNext")) is None:
            _insert_ppr_child(ppr, ppr.makeelement(_w("keepNext"), {}))

        if len(ppr):
            p.append(ppr)

        if kind == "blank":
            if rpr_tpl is not None:
                mark = copy.deepcopy(rpr_tpl)
                ppr_el = p.find(_w("pPr"))
                if ppr_el is None:
                    ppr_el = p.makeelement(_w("pPr"), {})
                    p.insert(0, ppr_el)
                _insert_ppr_child(ppr_el, mark)
            paragraphs.append(p)
            continue

        size = None
        bold = False
        if kind == "h1":
            size, bold = round(base_size * 1.45), True
        elif kind == "h2":
            size, bold = round(base_size * 1.25), True
        elif kind == "h3":
            size, bold = round(base_size * 1.1), True

        if kind in ("bullet", "number"):
            p.append(_make_run(p, {"text": block["marker"] + "\t"}, rpr_tpl))
        for span in block["spans"]:
            p.append(_make_run(p, span, rpr_tpl, extra_bold=bold, size_half_points=size))
        paragraphs.append(p)
    return paragraphs


def _clone_blank(p_el):
    clone = copy.deepcopy(p_el)
    for child in list(clone):
        if _local(child) != "pPr":
            clone.remove(child)
    return clone


def apply_content_insertions(doc, insertions: Optional[Dict[str, str]]) -> int:
    """
    Inserts free text into the template's writable slots.
    `insertions` maps slot id -> typed text. Returns the number of slots filled.
    """
    if not insertions:
        return 0
    wanted = {k: v for k, v in insertions.items() if v is not None and str(v).strip()}
    if not wanted:
        return 0

    slots = {s["id"]: s for s in find_content_slots(doc)}
    body = doc.element.body
    filled = 0

    for slot_id, text in wanted.items():
        slot = slots.get(slot_id)
        if slot is None:
            continue
        gap = slot["_gap"]
        prev_el, next_el = slot["_prev"], slot["_next"]

        if gap:
            ref = gap[0]
            fallback = prev_el if prev_el is not None and _local(prev_el) == "p" else None
        elif slot["kind"] == "end":
            ref = next((b for b in reversed(_body_blocks(doc))
                        if _local(b) == "p" and _element_text(b).strip()), prev_el)
            fallback = None
        else:
            ref = next_el if next_el is not None and _local(next_el) == "p" else None
            fallback = None

        new_paras = build_content_paragraphs(text, ref, doc, fallback)
        if not new_paras:
            continue

        if gap:
            # Keep one blank line of breathing room against neighbouring content and
            # replace the rest of the blank space with the typed text.
            sequence = []
            if prev_el is not None:
                sequence.append(gap[0])
            sequence.extend(new_paras)
            if next_el is not None:
                sequence.append(gap[-1] if len(gap) >= 2 else _clone_blank(gap[0]))
            parent = gap[0].getparent()
            idx = parent.index(gap[0])
            for el in gap:
                if el.getparent() is not None:
                    el.getparent().remove(el)
            for offset, el in enumerate(sequence):
                parent.insert(idx + offset, el)
        elif slot["kind"] == "start" and next_el is not None:
            for el in new_paras:
                next_el.addprevious(el)
        else:
            sect = body.find(_w("sectPr"))
            if prev_el is not None:
                cursor = prev_el
                for el in new_paras:
                    cursor.addnext(el)
                    cursor = el
            elif sect is not None:
                for el in new_paras:
                    sect.addprevious(el)
            else:
                for el in new_paras:
                    body.append(el)
        filled += 1
    return filled


# ---------------------------------------------------------------------------
# Overlay fields — freely placed, movable blocks (references, serials, dates,
# address blocks, body box). Each field is written as a paragraph anchored to an
# absolute position on the page with <w:framePr>, so it floats exactly where the
# user dropped it without disturbing the letterhead, logos or the body flow.
# Positions arrive from the UI as percentages of the page, so they are
# resolution-independent and map straight onto the live preview.
# ---------------------------------------------------------------------------

DEFAULT_PAGE_W = 12240  # 8.5" in twips
DEFAULT_PAGE_H = 15840  # 11" in twips


def get_page_dimensions(doc) -> Dict[str, int]:
    """Reads the page size (twips) from the first section, falling back to US Letter."""
    width, height = DEFAULT_PAGE_W, DEFAULT_PAGE_H
    try:
        sect = doc.element.body.find(f"{_w('sectPr')}")
        if sect is not None:
            pg_sz = sect.find(_w("pgSz"))
            if pg_sz is not None:
                w_val = pg_sz.get(_w("w"))
                h_val = pg_sz.get(_w("h"))
                if w_val and str(w_val).isdigit():
                    width = int(w_val)
                if h_val and str(h_val).isdigit():
                    height = int(h_val)
    except Exception:
        pass
    return {"width": width, "height": height}


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def build_overlay_paragraph(doc, field: Dict[str, Any], page_w: int, page_h: int):
    """Builds a <w:p> that floats at an absolute page position via <w:framePr>."""
    body = doc.element.body
    try:
        x_pct = _clamp(float(field.get("xPct", 10)), 0, 98)
        y_pct = _clamp(float(field.get("yPct", 10)), 0, 98)
        w_pct = _clamp(float(field.get("wPct", 40)), 5, 100)
    except (TypeError, ValueError):
        x_pct, y_pct, w_pct = 10.0, 10.0, 40.0

    frame_w = max(720, round(w_pct / 100 * page_w))
    x_tw = round(x_pct / 100 * page_w)
    y_tw = round(y_pct / 100 * page_h)
    align = str(field.get("align", "left")).lower()
    if align not in ("left", "center", "right", "both"):
        align = "left"

    p = body.makeelement(_w("p"), {})
    ppr = p.makeelement(_w("pPr"), {})
    frame = ppr.makeelement(_w("framePr"), {
        _w("w"): str(frame_w),
        _w("hRule"): "auto",
        _w("wrap"): "around",
        _w("vAnchor"): "page",
        _w("hAnchor"): "page",
        _w("x"): str(x_tw),
        _w("y"): str(y_tw),
    })
    ppr.append(frame)
    _insert_ppr_child(ppr, ppr.makeelement(_w("jc"), {_w("val"): align}))
    p.append(ppr)

    size_half_points = None
    try:
        if field.get("fontSize"):
            size_half_points = max(8, round(float(field["fontSize"]) * 2))
    except (TypeError, ValueError):
        size_half_points = None

    def add_text_runs(text: str, bold: bool):
        lines = str(text).replace("\r\n", "\n").replace("\r", "\n").split("\n")
        for li, line in enumerate(lines):
            if li > 0:
                br_run = p.makeelement(_w("r"), {})
                br_run.append(br_run.makeelement(_w("br"), {}))
                p.append(br_run)
            if line == "":
                continue
            for span in parse_inline_markup(line):
                p.append(_make_run(
                    p, span, None,
                    extra_bold=bold or span.get("bold"),
                    size_half_points=size_half_points,
                ))

    label = str(field.get("label") or "").strip()
    text = str(field.get("text") or "")
    if label and "\n" not in text:
        # "Label: value" on one line, label in bold.
        p.append(_make_run(p, {"text": label + " "}, None, extra_bold=True, size_half_points=size_half_points))
        add_text_runs(text, bold=False)
    else:
        if label:
            add_text_runs(label, bold=True)
            if text:
                br_run = p.makeelement(_w("r"), {})
                br_run.append(br_run.makeelement(_w("br"), {}))
                p.append(br_run)
        add_text_runs(text, bold=False)
    return p


def apply_overlay_fields(doc, overlay_fields: Optional[List[Dict[str, Any]]]) -> int:
    """Places every overlay field as an absolutely-positioned frame in the body."""
    if not overlay_fields:
        return 0
    dims = get_page_dimensions(doc)
    page_w, page_h = dims["width"], dims["height"]
    body = doc.element.body
    sect = body.find(_w("sectPr"))
    placed = 0
    for field in overlay_fields:
        if not isinstance(field, dict):
            continue
        if not str(field.get("text") or "").strip() and not str(field.get("label") or "").strip():
            continue
        para = build_overlay_paragraph(doc, field, page_w, page_h)
        if sect is not None:
            sect.addprevious(para)
        else:
            body.append(para)
        placed += 1
    return placed


def expand_block_placeholders(doc, replacements: Dict[str, Any]) -> None:
    """
    A placeholder that sits alone in its paragraph and receives multi-line text is
    expanded into real paragraphs (keeping that paragraph's style), instead of
    being squashed onto a single line.
    """
    multi = {k: str(v) for k, v in (replacements or {}).items()
             if v is not None and ("\n" in str(v) or "\r" in str(v))}
    if not multi:
        return

    containers = [doc.element.body]
    for rel in doc.part.rels.values():
        if "header" in rel.reltype or "footer" in rel.reltype:
            try:
                containers.append(rel.target_part.element)
            except Exception:
                pass

    for container in containers:
        for p in list(container.iter(_w("p"))):
            text = _element_text(p).strip()
            if text in multi and p.getparent() is not None:
                new_paras = build_content_paragraphs(multi[text], p, doc)
                if not new_paras:
                    continue
                for el in new_paras:
                    p.addprevious(el)
                p.getparent().remove(p)


def number_to_words(n: float) -> str:
    """Converts a number to written English words (e.g. 45000 -> Forty-Five Thousand)."""
    try:
        n_int = int(n)
    except Exception:
        return str(n)

    ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
            "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
            "Seventeen", "Eighteen", "Nineteen"]
    tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]

    def convert_below_thousand(num):
        res = []
        if num >= 100:
            res.append(ones[num // 100] + " Hundred")
            num %= 100
        if num >= 20:
            t = tens[num // 10]
            if num % 10 != 0:
                t += "-" + ones[num % 10]
            res.append(t)
        elif num > 0:
            res.append(ones[num])
        return " ".join(res)

    if n_int == 0:
        return "Zero"

    parts = []
    billions = n_int // 1000000000
    n_int %= 1000000000
    if billions:
        parts.append(convert_below_thousand(billions) + " Billion")

    millions = n_int // 1000000
    n_int %= 1000000
    if millions:
        parts.append(convert_below_thousand(millions) + " Million")

    thousands = n_int // 1000
    n_int %= 1000
    if thousands:
        parts.append(convert_below_thousand(thousands) + " Thousand")

    if n_int:
        parts.append(convert_below_thousand(n_int))

    return " ".join(parts).strip()


def apply_formatting_filter(raw_value: Any, filter_type: str) -> str:
    """
    Applies built-in formatting filters:
    - currency:USD / currency:GHS / currency:EUR / currency
    - date:long / date:iso / date:relative
    - words (number to written words)
    - uppercase / lowercase / titlecase
    """
    if raw_value is None:
        return ""
    val_str = str(raw_value).strip()
    f = filter_type.strip().lower()

    # Currency formatters
    if f.startswith("currency"):
        parts = f.split(":")
        curr_code = parts[1].upper() if len(parts) > 1 else "USD"
        symbols = {"USD": "$", "GHS": "GH₵ ", "EUR": "€", "GBP": "£", "CREDITS": " CR"}
        clean_num = re.sub(r'[^0-9.-]', '', val_str)
        try:
            num = float(clean_num)
            symbol = symbols.get(curr_code, f"{curr_code} ")
            if curr_code == "CREDITS":
                return f"{num:,.2f}{symbol}"
            return f"{symbol}{num:,.2f}"
        except Exception:
            return val_str

    # Number to written words
    if f == "words":
        clean_num = re.sub(r'[^0-9.-]', '', val_str)
        try:
            num = float(clean_num)
            return number_to_words(num)
        except Exception:
            return val_str

    # Date formatters
    if f.startswith("date"):
        try:
            d = None
            for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%Y/%m/%d"):
                try:
                    d = datetime.datetime.strptime(val_str, fmt)
                    break
                except Exception:
                    pass
            if d:
                if "long" in f:
                    day = d.day
                    suffix = 'th' if 11 <= day <= 13 else {1: 'st', 2: 'nd', 3: 'rd'}.get(day % 10, 'th')
                    return d.strftime(f"%d{suffix} %B, %Y")
                elif "iso" in f:
                    return d.strftime("%Y-%m-%d")
        except Exception:
            pass

    # Text transform formatters
    if f == "uppercase":
        return val_str.upper()
    if f == "lowercase":
        return val_str.lower()
    if f == "titlecase":
        return val_str.title()

    return val_str


def extract_bracket_placeholders(text: str) -> List[Dict[str, Any]]:
    """
    Extracts all bracketed placeholders from text, including nested or clause placeholders.
    Detects conditional options separated by '/' for dropdown selection.
    """
    results = []
    seen_raw = set()

    # 1. First, check for outer clauses with options or nested brackets
    clause_pattern = re.compile(r'\[([^[\]]*\[[^[\]]+\][^[\]]*)\]')
    for cm in clause_pattern.finditer(text):
        raw = cm.group(0)
        inner = cm.group(1).strip()
        if raw in seen_raw:
            continue
        seen_raw.add(raw)

        options = []
        is_conditional = False
        if "/" in inner:
            is_conditional = True
            raw_options = [opt.strip() for opt in inner.split("/")]
            options = [opt for opt in raw_options if opt]

        short_label = generate_clean_label(inner)

        results.append({
            "raw": raw,
            "key": inner,
            "label": short_label,
            "type": "clause",
            "is_clause": True,
            "is_conditional": is_conditional,
            "options": options,
            "suggested": options[0] if options else inner
        })

    # 2. Next, find simple non-nested brackets: [Placeholder] or [Placeholder:filter]
    simple_matches = re.finditer(r'\[([^\[\]\n\r]+)\]', text)
    for m in simple_matches:
        raw = m.group(0)
        inner = m.group(1).strip()
        if not inner or raw in seen_raw:
            continue
        seen_raw.add(raw)

        # Check for filter syntax: e.g. [amount:currency:GHS]
        base_key = inner
        filter_name = ""
        if ":" in inner and not inner.lower().startswith("http"):
            parts = inner.split(":", 1)
            base_key = parts[0].strip()
            filter_name = parts[1].strip()

        inferred = infer_placeholder_type(base_key)
        results.append({
            "raw": raw,
            "key": base_key,
            "filter": filter_name,
            "label": base_key,
            "type": inferred["type"],
            "is_clause": False,
            "is_conditional": False,
            "options": [],
            "suggested": inferred["suggested"]
        })

    return results


def generate_clean_label(clause_text: str) -> str:
    """Generates a concise, human-friendly label for long clauses."""
    lower = clause_text.lower()
    if "is free" in lower or "setup fee" in lower or "subsidized" in lower or "surcharge" in lower:
        return "Fee & Subsidy Terms"
    if "service fee" in lower or "logistics fee" in lower or "deducts" in lower:
        return "Fee Rate Protocol"
    if "payout" in lower or "transfer" in lower or "timing" in lower:
        return "Payout / Transfer Window"
    if len(clause_text) > 30:
        return clause_text[:28] + "..."
    return clause_text


def infer_placeholder_type(key: str) -> Dict[str, str]:
    """Infers an input type and realistic dummy value for a placeholder key."""
    k_lower = key.lower()

    if any(w in k_lower for w in ["name", "client", "commander", "ranger", "vendor", "recipient"]):
        if any(w in k_lower for w in ["unit", "squadron", "business", "company"]):
            return {"type": "text", "suggested": "Aegis Recon Squadron 9"}
        return {"type": "text", "suggested": "Commander Valeria Cross"}

    if any(w in k_lower for w in ["fee", "price", "amount", "cost", "bounty", "credits", "$"]):
        return {"type": "number", "suggested": "45,000"}

    if any(w in k_lower for w in ["rate", "percentage", "%", "commission"]) or key.strip() == "X":
        return {"type": "number", "suggested": "6"}

    if any(w in k_lower for w in ["date", "time", "deadline", "timing", "schedule"]):
        if "timing" in k_lower:
            return {"type": "text", "suggested": "24 hours"}
        return {"type": "date", "suggested": "2026-12-01"}

    if any(w in k_lower for w in ["division", "specialization", "service", "category"]):
        return {"type": "text", "suggested": "Deep Space Plasma Interception"}

    if any(w in k_lower for w in ["sector", "location", "star"]):
        return {"type": "text", "suggested": "Kepler Outpost Sector 4"}

    if any(w in k_lower for w in ["vessel", "class", "ship"]):
        return {"type": "text", "suggested": "Vanguard Hyper-Cruiser MK-IV"}

    if any(w in k_lower for w in ["email", "mail"]):
        return {"type": "email", "suggested": "cross@novavanguard.space"}

    if any(w in k_lower for w in ["signature", "stamp"]):
        return {"type": "signature", "suggested": ""}

    return {"type": "text", "suggested": ""}


def scan_docx_template(docx_path: str) -> Dict[str, Any]:
    """
    Scans a DOCX file to extract metadata, text snippets, and all placeholders.
    """
    if not os.path.exists(docx_path):
        raise FileNotFoundError(f"Template not found: {docx_path}")

    doc = docx.Document(docx_path)
    all_text_chunks = []
    paragraphs_info = []

    for p_idx, p in enumerate(doc.paragraphs):
        p_text = p.text
        if p_text:
            all_text_chunks.append(p_text)
            has_brackets = "[" in p_text and "]" in p_text
            paragraphs_info.append({
                "index": p_idx,
                "text": p_text,
                "style": p.style.name if p.style else "Normal",
                "has_brackets": has_brackets
            })

    table_count = len(doc.tables)
    for t_idx, table in enumerate(doc.tables):
        for r_idx, row in enumerate(table.rows):
            for c_idx, cell in enumerate(row.cells):
                for p in cell.paragraphs:
                    if p.text:
                        all_text_chunks.append(p.text)

    # Scan headers and footers safely without creating dummy parts
    for hfp in get_safe_header_footer_paragraphs(doc):
        if hfp.text:
            all_text_chunks.append(hfp.text)

    full_text = "\n".join(all_text_chunks)
    placeholders_list = extract_bracket_placeholders(full_text)
    standalone = {chunk.strip() for chunk in all_text_chunks}

    for item in placeholders_list:
        raw = item["raw"]
        item["occurrences"] = full_text.count(raw)
        # A field alone on its own line (e.g. "[Body]") or named like body text gets
        # a multi-line editor; its paragraphs are expanded properly on generation.
        key_lower = str(item.get("key", "")).lower()
        item["multiline"] = bool(
            item.get("is_clause")
            or raw in standalone
            or any(w in key_lower for w in BODY_MARKER_WORDS)
        ) and item.get("type") not in ("date", "email", "signature", "number")
        item["standalone"] = raw in standalone

        snippets = []
        for p_info in paragraphs_info:
            if raw in p_info["text"]:
                txt = p_info["text"]
                pos = txt.find(raw)
                start = max(0, pos - 40)
                end = min(len(txt), pos + len(raw) + 40)
                snippet = ("..." if start > 0 else "") + txt[start:end] + ("..." if end < len(txt) else "")
                snippets.append(snippet)
                if len(snippets) >= 3:
                    break
        item["snippets"] = snippets

    words = sum(len(txt.split()) for txt in all_text_chunks)
    file_size = os.path.getsize(docx_path)
    body_text = any(_element_text(b).strip() for b in _body_blocks(doc))

    return {
        "filename": os.path.basename(docx_path),
        "filepath": docx_path,
        "filesize": file_size,
        "paragraph_count": len(doc.paragraphs),
        "table_count": table_count,
        "word_count": words,
        "placeholders": placeholders_list,
        "paragraphs": paragraphs_info,
        "content_slots": public_slots(find_content_slots(doc)),
        "is_blank_body": not body_text,
        "page": get_page_dimensions(doc),
    }


def find_text_in_docx(docx_path: str, search_query: str) -> Dict[str, Any]:
    """
    Searches for exact text or phrase in a document, returning occurrences and snippets.
    Used when a user adds a new custom placeholder by highlighting or typing.
    """
    if not os.path.exists(docx_path):
        return {"found": False, "count": 0, "snippets": []}

    doc = docx.Document(docx_path)
    count = 0
    snippets = []

    for p in doc.paragraphs:
        if search_query in p.text:
            p_count = p.text.count(search_query)
            count += p_count
            pos = p.text.find(search_query)
            start = max(0, pos - 40)
            end = min(len(p.text), pos + len(search_query) + 40)
            snippet = ("..." if start > 0 else "") + p.text[start:end] + ("..." if end < len(p.text) else "")
            snippets.append(snippet)

    for t in doc.tables:
        for r in t.rows:
            for c in r.cells:
                for p in c.paragraphs:
                    if search_query in p.text:
                        count += p.text.count(search_query)

    return {
        "found": count > 0,
        "count": count,
        "snippets": snippets[:3]
    }


def replace_in_paragraph(paragraph, search_text: str, replace_text: str, signature_image_path: Optional[str] = None) -> int:
    """
    Replaces all occurrences of search_text in a paragraph while preserving
    font formatting across multi-run splits in Word XML.
    If signature_image_path is provided and search_text is a signature tag,
    embeds the image directly into the run!
    """
    if search_text not in paragraph.text:
        return 0

    # Line breaks are kept: python-docx turns "\n" into a real <w:br/> line break.
    clean_replace = str(replace_text).replace('\r\n', '\n').replace('\r', '\n')

    count = 0
    max_loops = 50
    while search_text in paragraph.text and max_loops > 0:
        max_loops -= 1
        runs = paragraph.runs
        if not runs:
            break

        run_starts = []
        cur_pos = 0
        for r in runs:
            run_starts.append(cur_pos)
            cur_pos += len(r.text)

        idx = paragraph.text.find(search_text)
        if idx == -1:
            break
        end_idx = idx + len(search_text)

        start_r_idx = None
        end_r_idx = None
        for i, r in enumerate(runs):
            r_start = run_starts[i]
            r_end = r_start + len(r.text)
            if r_start <= idx < r_end:
                start_r_idx = i
            if r_start < end_idx <= r_end:
                end_r_idx = i
                break

        if start_r_idx is None or end_r_idx is None:
            for r in runs:
                if search_text in r.text:
                    r.text = r.text.replace(search_text, clean_replace)
            break

        if start_r_idx == end_r_idx:
            r = runs[start_r_idx]
            offset = idx - run_starts[start_r_idx]
            r.text = r.text[:offset] + clean_replace + r.text[offset + len(search_text):]
            if signature_image_path and os.path.exists(signature_image_path) and any(w in search_text.lower() for w in ["signature", "stamp"]):
                r.text = ""
                r.add_picture(signature_image_path, width=Inches(1.5))
        else:
            first_run = runs[start_r_idx]
            offset_first = idx - run_starts[start_r_idx]
            first_run.text = first_run.text[:offset_first] + clean_replace

            for middle_i in range(start_r_idx + 1, end_r_idx):
                runs[middle_i].text = ""

            last_run = runs[end_r_idx]
            offset_last = end_idx - run_starts[end_r_idx]
            last_run.text = last_run.text[offset_last:]

            if signature_image_path and os.path.exists(signature_image_path) and any(w in search_text.lower() for w in ["signature", "stamp"]):
                first_run.text = ""
                first_run.add_picture(signature_image_path, width=Inches(1.5))

        count += 1

    return count


def replace_in_doc(doc, replacements: Dict[str, str], signature_path: Optional[str] = None):
    """
    Applies replacements across all paragraphs, tables, headers, and footers.
    Processes compound clauses first to avoid inner placeholder conflicts.
    """
    sorted_pairs = sorted(replacements.items(), key=lambda x: len(x[0]), reverse=True)

    def process_p(p):
        for search_key, val in sorted_pairs:
            if search_key in p.text:
                replace_in_paragraph(p, search_key, str(val), signature_path)

    for p in doc.paragraphs:
        process_p(p)

    for t in doc.tables:
        for row in t.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    process_p(p)

    for hfp in get_safe_header_footer_paragraphs(doc):
        process_p(hfp)


def generate_document(
    template_path: str,
    output_path: str,
    replacements: Dict[str, str],
    signature_data_url: Optional[str] = None,
    hidden_clauses: Optional[List[str]] = None,
    insertions: Optional[Dict[str, str]] = None,
    overlay_fields: Optional[List[Dict[str, Any]]] = None
) -> str:
    """
    Generates a single customized DOCX by inserting free text into writable slots,
    placing movable overlay fields (references, serials, dates, body box),
    substituting placeholders, embedding an optional digital signature and pruning
    optional clauses.
    """
    if not os.path.exists(template_path):
        raise FileNotFoundError(f"Template not found: {template_path}")

    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    doc = docx.Document(template_path)

    # 0. Free text first (slot ids refer to the untouched template), so any [Field]
    #    tokens typed into it are filled by the replacement pass below.
    apply_content_insertions(doc, insertions)
    apply_overlay_fields(doc, overlay_fields)
    expand_block_placeholders(doc, replacements)

    # 1. Handle optional paragraph exclusion if specified
    if hidden_clauses:
        for phrase in hidden_clauses:
            if not phrase:
                continue
            for p in list(doc.paragraphs):
                if phrase in p.text:
                    try:
                        p._element.getparent().remove(p._element)
                    except Exception:
                        pass
            for table in doc.tables:
                for row in table.rows:
                    for cell in row.cells:
                        for p in list(cell.paragraphs):
                            if phrase in p.text:
                                try:
                                    p._element.getparent().remove(p._element)
                                except Exception:
                                    pass

    # 2. Extract signature image to temporary file if provided as base64
    temp_sig_path = None
    if signature_data_url and "," in signature_data_url:
        try:
            header, encoded = signature_data_url.split(",", 1)
            sig_bytes = base64.b64decode(encoded)
            fd, temp_sig_path = tempfile.mkstemp(suffix=".png")
            os.close(fd)
            with open(temp_sig_path, "wb") as f:
                f.write(sig_bytes)
        except Exception:
            temp_sig_path = None

    try:
        replace_in_doc(doc, replacements, signature_path=temp_sig_path)
        doc.save(output_path)
    finally:
        if temp_sig_path and os.path.exists(temp_sig_path):
            try:
                os.remove(temp_sig_path)
            except Exception:
                pass

    return output_path


def convert_docx_to_pdf(docx_path: str, output_pdf_path: str) -> str:
    """
    Converts DOCX to PDF using native Microsoft Word via COM for 100% genuine layout fidelity.
    Robustly handles Dispatch retry and clean cleanup of Word process handles.
    """
    docx_path = os.path.abspath(docx_path)
    output_pdf_path = os.path.abspath(output_pdf_path)
    os.makedirs(os.path.dirname(output_pdf_path), exist_ok=True)

    if not HAS_WIN32COM:
        raise RuntimeError("Microsoft Word (win32com) is not installed or available on this host.")

    pythoncom.CoInitialize()
    word = None
    doc = None
    try:
        try:
            word = win32com.client.DispatchEx("Word.Application")
        except Exception:
            word = win32com.client.Dispatch("Word.Application")
        word.Visible = False
        word.DisplayAlerts = 0  # wdAlertsNone
        doc = word.Documents.Open(docx_path, ConfirmConversions=False, ReadOnly=True, AddToRecentFiles=False)
        doc.SaveAs2(output_pdf_path, FileFormat=17)  # wdFormatPDF = 17
    finally:
        if doc:
            try:
                doc.Close(SaveChanges=0)
            except Exception:
                pass
        if word:
            try:
                word.Quit()
            except Exception:
                pass
        pythoncom.CoUninitialize()

    if not os.path.exists(output_pdf_path):
        raise RuntimeError("PDF generation failed: Output file was not created.")

    return output_pdf_path


def render_pdf_to_images(pdf_path: str, dpi: int = 150) -> List[str]:
    """
    Renders all pages of a PDF into base64 PNG images for authentic realistic in-browser preview.
    """
    if not os.path.exists(pdf_path):
        return []

    doc = pymupdf.open(pdf_path)
    images = []
    for page in doc:
        pix = page.get_pixmap(dpi=dpi)
        img_bytes = pix.tobytes("png")
        b64 = base64.b64encode(img_bytes).decode("ascii")
        images.append(f"data:image/png;base64,{b64}")
    doc.close()
    return images


def convert_pdf_to_docx(pdf_path: str, output_docx_path: str) -> str:
    """
    Imports a PDF as a design-preserving DOCX template: page artwork is kept as a
    behind-text background and body text becomes editable Word paragraphs.
    See backend/pdf_import.py.
    """
    from backend.pdf_import import convert_pdf_to_docx as _import_pdf
    pdf_path = os.path.abspath(pdf_path)
    output_docx_path = os.path.abspath(output_docx_path)
    os.makedirs(os.path.dirname(output_docx_path), exist_ok=True)
    return _import_pdf(pdf_path, output_docx_path)


def _escape_html(text: str) -> str:
    return (
        str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def _fill_preview_html(html: str, source_text: str, sorted_reps, signature_data_url: Optional[str]) -> str:
    """Highlights filled values and still-empty [placeholders] inside escaped HTML."""
    for raw_k, val in sorted_reps:
        if raw_k not in source_text:
            continue
        clean_val = str(val).strip() if val is not None else ""
        if signature_data_url and any(w in raw_k.lower() for w in ["signature", "stamp"]):
            if signature_data_url.startswith("data:image/"):
                sig_html = (
                    f'<img src="{_escape_html(signature_data_url)}" alt="Digital Signature" '
                    'class="inline-block h-8 max-w-[140px] border-b border-dashed border-teal-500 align-middle my-1" />'
                )
                html = html.replace(_escape_html(raw_k), sig_html)
        elif clean_val:
            escaped_val = _escape_html(clean_val).replace("\r\n", "\n").replace("\n", "<br/>")
            safe_key = re.sub(r'[^a-zA-Z0-9_-]', '', raw_k)[:25]
            html = html.replace(
                _escape_html(raw_k),
                f'<span class="doc-filled" data-key="{safe_key}">{escaped_val}</span>'
            )
    return re.sub(
        r'\[([^\[\]\n\r<>]+)\]',
        lambda m: f'<span class="doc-placeholder">{m.group(0)}</span>',
        html,
    )


def render_content_blocks_html(text: str, sorted_reps=None, signature_data_url=None) -> List[Dict[str, str]]:
    """Renders typed slot text with the same rules used when writing the DOCX."""
    out = []
    for block in parse_content_blocks(text):
        if block["kind"] == "blank":
            out.append({"kind": "blank", "html": ""})
            continue
        parts = []
        source = ""
        for span in block["spans"]:
            piece = _escape_html(span["text"])
            source += span["text"]
            if span["bold"]:
                piece = f"<strong>{piece}</strong>"
            if span["italic"]:
                piece = f"<em>{piece}</em>"
            parts.append(piece)
        html = "".join(parts)
        if sorted_reps is not None:
            html = _fill_preview_html(html, source, sorted_reps, signature_data_url)
        entry = {"kind": block["kind"], "html": html}
        if block.get("marker"):
            entry["marker"] = block["marker"]
        out.append(entry)
    return out


def render_html_preview(
    docx_path: str,
    replacements: Optional[Dict[str, str]] = None,
    hidden_clauses: Optional[List[str]] = None,
    signature_data_url: Optional[str] = None,
    insertions: Optional[Dict[str, str]] = None
) -> List[Dict[str, Any]]:
    """
    Produces an ordered, structured preview of the document body for the live view:
    header/footer text, paragraphs, tables, images and the writable content slots
    (with any typed text rendered in place). Values are HTML-escaped.
    """
    if not os.path.exists(docx_path):
        return []

    doc = docx.Document(docx_path)
    reps = replacements or {}
    excluded = [h for h in (hidden_clauses or []) if h]
    inserts = insertions or {}
    sorted_reps = sorted(reps.items(), key=lambda x: len(x[0]), reverse=True)

    def text_html(txt: str) -> str:
        return _fill_preview_html(_escape_html(txt), txt, sorted_reps, signature_data_url)

    def slot_element(slot):
        typed = str(inserts.get(slot["id"]) or "")
        return {
            "type": "slot",
            "slot_id": slot["id"],
            "label": slot["label"],
            "hint": slot.get("hint", ""),
            "primary": slot.get("primary", False),
            "filled": bool(typed.strip()),
            "blocks": render_content_blocks_html(typed, sorted_reps, signature_data_url) if typed.strip() else [],
        }

    elements: List[Dict[str, Any]] = []

    header_lines, footer_lines = [], []
    has_background = False
    try:
        for rel in doc.part.rels.values():
            target = None
            if "header" in rel.reltype and rel.target_part.element.xpath(".//wp:anchor[@behindDoc='1']"):
                has_background = True
            if "header" in rel.reltype:
                target = header_lines
            elif "footer" in rel.reltype:
                target = footer_lines
            if target is None:
                continue
            for p_elem in rel.target_part.element.xpath(".//w:p"):
                t = _element_text(p_elem).strip()
                if t and t not in target:
                    target.append(t)
    except Exception:
        pass
    if has_background:
        elements.append({"type": "image", "label": "Page design from your PDF (kept as the background)"})
    if header_lines:
        elements.append({"type": "header", "rendered_html": "<br/>".join(text_html(t) for t in header_lines)})

    slots = find_content_slots(doc)
    gap_starts = {s["position"]: s for s in slots if s["kind"] == "gap"}
    gap_members = set()
    for s in slots:
        for el in s["_gap"]:
            gap_members.add(id(el))

    for s in slots:
        if s["kind"] == "start":
            elements.append(slot_element(s))

    for idx, block in enumerate(_body_blocks(doc)):
        if idx in gap_starts:
            elements.append(slot_element(gap_starts[idx]))
            continue
        if id(block) in gap_members:
            continue

        name = _local(block)
        if name == "tbl":
            rows = []
            for tr in block.iter(_w("tr")):
                cells = []
                for tc in tr.findall(_w("tc")):
                    cell_text = "\n".join(
                        _element_text(p) for p in tc.iter(_w("p"))
                    ).strip()
                    if any(h in cell_text for h in excluded):
                        cell_text = ""
                    cells.append(text_html(cell_text).replace("\n", "<br/>"))
                rows.append(cells)
            if rows:
                elements.append({"type": "table", "rows": rows})
            continue

        txt = _element_text(block)
        if not txt.strip():
            if block.xpath(".//w:drawing | .//w:pict | .//*[local-name()='AlternateContent']"):
                elements.append({"type": "image"})
            continue
        if any(h in txt for h in excluded):
            continue

        para = Paragraph(block, doc.part) if name == "p" else None
        style_name = "Normal"
        align = ""
        if para is not None:
            try:
                style_name = para.style.name if para.style else "Normal"
            except Exception:
                pass
            try:
                jc = block.find(f"{_w('pPr')}/{_w('jc')}")
                align = (jc.get(_w("val")) if jc is not None else "") or ""
            except Exception:
                align = ""
        is_heading = "heading" in style_name.lower() or "title" in style_name.lower()

        stripped = txt.strip()
        block_value = reps.get(stripped)
        if block_value and ("\n" in str(block_value)) and stripped.startswith("["):
            # Multi-line value for a stand-alone placeholder -> show as paragraphs.
            elements.append({
                "type": "slot",
                "slot_id": None,
                "label": stripped,
                "filled": True,
                "blocks": render_content_blocks_html(str(block_value), sorted_reps, signature_data_url),
            })
            continue

        elements.append({
            "type": "paragraph",
            "style": style_name,
            "is_heading": is_heading,
            "align": {"center": "center", "right": "right", "end": "right", "both": "justify"}.get(align, ""),
            "raw_text": txt,
            "rendered_html": text_html(txt).replace("\n", "<br/>"),
        })

    for s in slots:
        if s["kind"] == "end":
            elements.append(slot_element(s))

    if footer_lines:
        elements.append({"type": "footer", "rendered_html": "<br/>".join(text_html(t) for t in footer_lines)})

    return elements
