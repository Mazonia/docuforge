"""
DocuForge PDF -> DOCX template import.

PDF letterheads and forms are mostly artwork (logos, colour bands, patterns), so a
plain text dump loses everything that makes them a template. This importer keeps
the design and makes the body editable:

  * Each PDF page becomes a Word section of the same page size.
  * The page artwork - images, vector graphics and the letterhead's own header /
    footer text - is rendered to a full-page image and anchored *behind text* in
    that section's header, so it looks exactly like the PDF and repeats if the
    content flows onto another page.
  * Body text (and any [Placeholder] anywhere on the page) is removed from that
    image and rebuilt as real, editable Word paragraphs at the same position,
    font, size, weight and colour.
  * Margins are fitted to the empty area of the page, and large vertical gaps
    become blank lines, so DocuForge offers them as writable spaces.
"""

import io
import re
import copy
from typing import Any, Dict, List, Optional, Tuple

import docx
import pymupdf
from docx.enum.section import WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor

MAX_PAGES = 100
HEADER_BAND = 0.15   # top 15% of the page: letterhead territory
FOOTER_BAND = 0.85   # bottom 15%
MIN_MARGIN = 36.0    # points (0.5")
PAD = 14.0           # breathing room between artwork and text, points


class PdfImportError(ValueError):
    """A PDF that cannot be used as a template, with a user-facing message."""


# ---------------------------------------------------------------------------
# Text extraction
# ---------------------------------------------------------------------------

# PDF base fonts / TeX fonts -> metric-compatible fonts that ship with Windows & Word,
# so lines keep the same width and pages don't grow.
_FONT_EQUIVALENTS = [
    (r"^(times|nimbusrom|nimbus ?roman|tex ?gyre ?termes|liberation ?serif|tinos|cmr|lmroman|"
     r"computer ?modern|ptm|utm|stix|cmbx|cmti|cmsl)", "Times New Roman"),
    (r"^(helvetica|arial|nimbussan|nimbus ?sans|liberation ?sans|arimo|tex ?gyre ?heros|phv|uhv|"
     r"cmss|lmsans)", "Arial"),
    (r"^(courier|nimbusmon|nimbus ?mono|liberation ?mono|cousine|cmtt|lmmono|pcr)", "Courier New"),
    (r"^(symbol|cmsy|cmmi|msam|msbm)", "Symbol"),
    (r"^(zapf ?dingbats|dingbats)", "Wingdings"),
]


def _word_font(name: str) -> str:
    key = re.sub(r"[\s_-]", "", name).lower()
    for pattern, target in _FONT_EQUIVALENTS:
        if re.match(pattern.replace(" ?", "").replace(" ", ""), key):
            return target
    return name


def _clean_font_name(name: str) -> str:
    return _word_font(_strip_font_name(name))


def _strip_font_name(name: str) -> str:
    name = re.sub(r"^[A-Z]{6}\+", "", name or "")            # subset prefix
    name = re.sub(r"[-,](Bold|Italic|Oblique|Regular|Medium|Light|Semibold|SemiBold|"
                  r"Black|Heavy|Thin|ExtraBold|ExtraLight|Book|Roman|MT|PS|BoldItalic|"
                  r"BoldOblique|LightItalic|MediumItalic|SemiBoldItalic)+.*$", "", name)
    name = re.sub(r"(MT|PS|PSMT)$", "", name)
    name = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name).strip()  # TimesNewRoman -> Times New Roman
    return name or "Calibri"


def _span_style(span: Dict[str, Any]) -> Dict[str, Any]:
    font = span.get("font", "")
    flags = span.get("flags", 0)
    color = span.get("color", 0) or 0
    return {
        "font": _clean_font_name(font),
        "size": round(float(span.get("size", 11)) * 2) / 2,
        "bold": bool(flags & 16) or bool(re.search(r"bold|black|heavy|semibold", font, re.I)),
        "italic": bool(flags & 2) or bool(re.search(r"italic|oblique", font, re.I)),
        "color": ((color >> 16) & 255, (color >> 8) & 255, color & 255),
    }


def _page_text_blocks(page) -> List[Dict[str, Any]]:
    """Text blocks with lines and styled spans, in reading order."""
    data = page.get_text("dict", flags=pymupdf.TEXT_PRESERVE_WHITESPACE)
    blocks = []
    for b in data.get("blocks", []):
        if b.get("type") != 0:
            continue
        lines = []
        for ln in b.get("lines", []):
            spans = [s for s in ln.get("spans", []) if s.get("text", "")]
            text = "".join(s["text"] for s in spans)
            if not text.strip():
                continue
            d = ln.get("dir", (1, 0))
            lines.append({
                "bbox": ln["bbox"],
                "spans": spans,
                "text": text,
                "horizontal": abs(d[1]) < 0.05 and d[0] > 0,
            })
        if not lines:
            continue
        for part in _split_side_by_side(lines):
            blocks.append(_make_block(part))
    blocks.sort(key=lambda b: (round(b["bbox"][1], 1), b["bbox"][0]))
    return blocks


def _make_block(lines) -> Dict[str, Any]:
    return {
        "bbox": (
            min(l["bbox"][0] for l in lines),
            min(l["bbox"][1] for l in lines),
            max(l["bbox"][2] for l in lines),
            max(l["bbox"][3] for l in lines),
        ),
        "lines": lines,
        "text": "\n".join(l["text"] for l in lines),
    }


def _split_side_by_side(lines) -> List[List[Dict[str, Any]]]:
    """
    PyMuPDF sometimes puts text that shares a baseline but sits far apart (e.g.
    'Our Ref ...' and the date) into one block. Split such blocks into columns so
    they can be laid out on one line with tab stops.
    """
    def baseline(l):
        return l["spans"][0]["origin"][1]

    shares = any(
        abs(baseline(a) - baseline(b)) < 2
        and (b["bbox"][0] > a["bbox"][2] + 6 or a["bbox"][0] > b["bbox"][2] + 6)
        for i, a in enumerate(lines) for b in lines[i + 1:]
    )
    if not shares:
        return [lines]
    columns: List[List[Dict[str, Any]]] = []
    for ln in sorted(lines, key=lambda l: l["bbox"][0]):
        for col in columns:
            if abs(col[0]["bbox"][0] - ln["bbox"][0]) < 20:
                col.append(ln)
                break
        else:
            columns.append([ln])
    for col in columns:
        col.sort(key=baseline)
    return columns


def _band_artwork(page) -> Tuple[bool, bool]:
    """Does the page have images / vector artwork in its top or bottom band?"""
    h = page.rect.height
    rects = []
    try:
        rects += [pymupdf.Rect(i["bbox"]) for i in page.get_image_info()]
    except Exception:
        pass
    try:
        rects += [d["rect"] for d in page.get_drawings() if d.get("rect") is not None]
    except Exception:
        pass
    rects = [r for r in rects if r.width > 4 and r.height > 2]
    top = any(r.y0 < h * (HEADER_BAND + 0.05) for r in rects)
    bottom = any(r.y1 > h * (FOOTER_BAND - 0.05) for r in rects)
    return top, bottom


def _classify_blocks(blocks, page) -> Tuple[List[Dict], List[Dict]]:
    """
    Splits text into editable body text and letterhead 'chrome' that stays baked
    into the page artwork. Band text counts as chrome only on a real letterhead
    (artwork in that band) or when it is small print like page numbers.
    """
    height = page.rect.height
    top_art, bottom_art = _band_artwork(page)
    body, chrome = [], []
    for b in blocks:
        x0, y0, x1, y1 = b["bbox"]
        has_field = "[" in b["text"] and "]" in b["text"]
        rotated = not all(l["horizontal"] for l in b["lines"])
        size = max(_span_style(s)["size"] for l in b["lines"] for s in l["spans"])
        small_print = size <= 9.5 and len(b["lines"]) <= 3
        in_top = y1 <= height * HEADER_BAND
        in_bottom = y0 >= height * FOOTER_BAND
        chrome_band = (in_top and (top_art or small_print)) or (in_bottom and (bottom_art or small_print))
        if has_field and not rotated:
            body.append(b)
        elif chrome_band or rotated:
            chrome.append(b)
        else:
            body.append(b)
    return body, chrome


# ---------------------------------------------------------------------------
# Artwork rendering & layout analysis
# ---------------------------------------------------------------------------

def _render_artwork(pdf, page_index: int, body_blocks, dpi: int):
    """Renders the page without its body text. Returns (image bytes, ext, ink mask info)."""
    tmp = pymupdf.open()
    tmp.insert_pdf(pdf, from_page=page_index, to_page=page_index)
    p = tmp[0]
    redacted = False
    for b in body_blocks:
        for ln in b["lines"]:
            for s in ln["spans"]:
                r = pymupdf.Rect(s["bbox"])
                if r.is_empty or r.is_infinite:
                    continue
                p.add_redact_annot(r, fill=False)
                redacted = True
    if redacted:
        p.apply_redactions(
            images=pymupdf.PDF_REDACT_IMAGE_NONE,
            graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
            text=pymupdf.PDF_REDACT_TEXT_REMOVE,
        )

    mask_pix = p.get_pixmap(dpi=24, colorspace=pymupdf.csGRAY, alpha=False)
    full = p.get_pixmap(dpi=dpi, alpha=False)
    png = full.tobytes("png")
    try:
        jpg = full.tobytes("jpeg", jpg_quality=88)
    except Exception:
        jpg = None
    tmp.close()

    if jpg is not None and len(jpg) < len(png) * 0.7:
        image, ext = jpg, "jpeg"
    else:
        image, ext = png, "png"
    return image, ext, mask_pix


def _ink_rows_cols(mask_pix, threshold: int = 238):
    w, h = mask_pix.width, mask_pix.height
    samples = mask_pix.samples
    stride = mask_pix.stride
    ink = [[samples[y * stride + x] < threshold for x in range(w)] for y in range(h)]
    return ink, w, h


def _fit_margins(mask_pix, page_w: float, page_h: float, body_blocks) -> Dict[str, float]:
    """
    Finds the empty writing area of the page from the artwork: margins clear the
    letterhead bands and side decorations, but never cut into existing body text.
    """
    ink, w, h = _ink_rows_cols(mask_pix)
    sx, sy = page_w / w, page_h / h
    total_ink = sum(sum(r) for r in ink)

    top = bottom = left = right = 72.0
    if total_ink > (w * h) * 0.002:
        c0, c1 = int(w * 0.12), int(w * 0.88)
        row_ink = [any(ink[y][c0:c1]) for y in range(h)]
        top_rows = [y for y in range(int(h * 0.35)) if row_ink[y]]
        bottom_rows = [y for y in range(int(h * 0.65), h) if row_ink[y]]
        top = (max(top_rows) + 1) * sy + PAD if top_rows else MIN_MARGIN
        bottom = (h - min(bottom_rows)) * sy + PAD if bottom_rows else MIN_MARGIN

        r0 = max(0, int(top / sy))
        r1 = min(h, int((page_h - bottom) / sy))
        if r1 > r0:
            col_ink = [any(ink[y][x] for y in range(r0, r1)) for x in range(w)]
            left_cols = [x for x in range(int(w * 0.3)) if col_ink[x]]
            right_cols = [x for x in range(int(w * 0.7), w) if col_ink[x]]
            left = (max(left_cols) + 1) * sx + PAD if left_cols else 72.0
            right = (w - min(right_cols)) * sx + PAD if right_cols else 72.0

    top = max(top, MIN_MARGIN)
    bottom = max(bottom, MIN_MARGIN)
    left = max(left, MIN_MARGIN)
    right = max(right, MIN_MARGIN)

    # Never let a margin swallow body text that is already on the page.
    if body_blocks:
        left = min(left, min(b["bbox"][0] for b in body_blocks) - 1)
        # Extra room on the right and bottom absorbs wider substitute fonts.
        right = max(18.0, min(right, page_w - max(b["bbox"][2] for b in body_blocks) - 1) - 12)
        top = min(top, min(b["bbox"][1] for b in body_blocks) - 1)
        bottom = max(18.0, min(bottom, page_h - max(b["bbox"][3] for b in body_blocks) - 2) - 30)

    # Keep a usable writing area even on very busy pages.
    if page_w - left - right < page_w * 0.35:
        left = right = max(MIN_MARGIN, page_w * 0.12)
    if page_h - top - bottom < page_h * 0.3:
        top = bottom = max(MIN_MARGIN, page_h * 0.1)
    def region_has_ink(y_top: float, y_bottom: float, x_left: float, x_right: float) -> bool:
        ya, yb = max(0, int(y_top / sy)), min(h, int(y_bottom / sy) + 1)
        xa, xb = max(0, int(x_left / sx)), min(w, int(x_right / sx) + 1)
        return any(any(ink[y][xa:xb]) for y in range(ya, yb))

    return {"top": max(top, 0), "bottom": max(bottom, 0), "left": max(left, 0), "right": max(right, 0),
            "has_art": total_ink > (w * h) * 0.002, "has_ink": region_has_ink}


# ---------------------------------------------------------------------------
# DOCX building
# ---------------------------------------------------------------------------

def _anchor_behind_text(run, width_emu: int, height_emu: int):
    """Turns the inline picture in `run` into a page-anchored, behind-text image."""
    inline = run._r.find(".//" + qn("wp:inline"))
    if inline is None:
        return
    anchor = inline.makeelement(qn("wp:anchor"), {
        "distT": "0", "distB": "0", "distL": "0", "distR": "0", "simplePos": "0",
        "relativeHeight": "0", "behindDoc": "1", "locked": "1", "layoutInCell": "1",
        "allowOverlap": "1",
    })

    def sub(parent, tag, attrs=None, text=None):
        el = parent.makeelement(qn(tag), attrs or {})
        if text is not None:
            el.text = text
        parent.append(el)
        return el

    sub(anchor, "wp:simplePos", {"x": "0", "y": "0"})
    ph = sub(anchor, "wp:positionH", {"relativeFrom": "page"})
    sub(ph, "wp:posOffset", text="0")
    pv = sub(anchor, "wp:positionV", {"relativeFrom": "page"})
    sub(pv, "wp:posOffset", text="0")
    sub(anchor, "wp:extent", {"cx": str(width_emu), "cy": str(height_emu)})
    sub(anchor, "wp:effectExtent", {"l": "0", "t": "0", "r": "0", "b": "0"})
    sub(anchor, "wp:wrapNone")
    for tag in ("wp:docPr", "wp:cNvGraphicFramePr"):
        el = inline.find(qn(tag))
        if el is not None:
            anchor.append(copy.deepcopy(el))
    anchor.append(copy.deepcopy(inline.find(qn("a:graphic"))))
    inline.getparent().replace(inline, anchor)


def _set_background(section, image: bytes, page_w: float, page_h: float):
    header = section.header
    header.is_linked_to_previous = False
    p = header.paragraphs[0] if header.paragraphs else header.add_paragraph()
    for r in list(p.runs):
        r._r.getparent().remove(r._r)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = Pt(1)
    p.paragraph_format.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    run = p.add_run()
    run.font.size = Pt(1)
    run.add_picture(io.BytesIO(image), width=Pt(page_w), height=Pt(page_h))
    _anchor_behind_text(run, int(Pt(page_w)), int(Pt(page_h)))


def _merge_spans(spans) -> List[Dict[str, Any]]:
    out = []
    for s in spans:
        st = _span_style(s)
        if out and out[-1]["style"] == st:
            out[-1]["text"] += s["text"]
        else:
            out.append({"text": s["text"], "style": st})
    return out


def _block_runs(block, reflow: bool) -> List[Dict[str, Any]]:
    """
    reflow=True joins wrapped lines with spaces (so a longer [Field] value can flow);
    otherwise the PDF's own line breaks are kept, which stops pages from growing
    when Word substitutes a slightly wider font.
    """
    x0, _, x1, _ = block["bbox"]
    width = max(x1 - x0, 1)
    pieces: List[Dict[str, Any]] = []
    lines = block["lines"]
    for i, ln in enumerate(lines):
        merged = _merge_spans(ln["spans"])
        if pieces and merged and pieces[-1]["style"] == merged[0]["style"]:
            pieces[-1]["text"] += merged[0]["text"]
            merged = merged[1:]
        pieces.extend(merged)
        if i < len(lines) - 1:
            wrapped = reflow and ln["bbox"][2] >= x1 - width * 0.12 and len(lines[i + 1]["text"].strip()) > 0
            sep = " " if wrapped else "\n"
            if pieces:
                pieces[-1]["text"] = pieces[-1]["text"].rstrip(" ") + sep
    return pieces


def _dominant_style(blocks) -> Optional[Dict[str, Any]]:
    weights: Dict[Tuple, int] = {}
    for b in blocks:
        for ln in b["lines"]:
            for s in ln["spans"]:
                st = _span_style(s)
                key = (st["font"], st["size"])
                weights[key] = weights.get(key, 0) + len(s["text"].strip())
    if not weights:
        return None
    font, size = max(weights.items(), key=lambda kv: kv[1])[0]
    return {"font": font, "size": size}


def _apply_run_style(run, style: Dict[str, Any]):
    run.font.name = style["font"]
    rpr = run._r.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is not None:
        rfonts.set(qn("w:eastAsia"), style["font"])
        rfonts.set(qn("w:cs"), style["font"])
    run.font.size = Pt(style["size"])
    if style["bold"]:
        run.font.bold = True
    if style["italic"]:
        run.font.italic = True
    if style["color"] != (0, 0, 0):
        run.font.color.rgb = RGBColor(*style["color"])


ASCENT = 0.8  # share of an exact-height Word line above the baseline (typical Latin fonts)


def _line_pitch(block) -> float:
    lines = block["lines"]
    size = max(_span_style(s)["size"] for l in lines for s in l["spans"])
    if len(lines) >= 2:
        ys = [l["spans"][0]["origin"][1] for l in lines]
        gaps = sorted(b - a for a, b in zip(ys, ys[1:]) if b - a > 0)
        if gaps:
            return max(gaps[len(gaps) // 2], size * 1.0)
    return size * 1.2


def _baselines(block) -> List[float]:
    return [l["spans"][0]["origin"][1] for l in block["lines"]]


def _group_rows(blocks) -> List[List[Dict[str, Any]]]:
    """
    Blocks side by side on the same baselines - 'Our Ref ... date', or label and
    value columns like 'Issued on: / Renewable on:' next to their dates - become one
    paragraph joined with tab stops.
    """
    rows: List[List[Dict[str, Any]]] = []
    for b in blocks:
        if rows:
            prev = rows[-1][0]
            pb, bb = _baselines(prev), _baselines(b)
            size = _span_style(b["lines"][0]["spans"][0])["size"]
            same_shape = all(len(x["lines"]) == len(b["lines"]) for x in rows[-1])
            no_overlap = all(b["bbox"][0] >= x["bbox"][2] - 1 or b["bbox"][2] <= x["bbox"][0] + 1 for x in rows[-1])
            if same_shape and no_overlap and all(abs(a - c) < size * 0.35 for a, c in zip(pb, bb)):
                rows[-1].append(b)
                continue
        rows.append([b])
    for r in rows:
        r.sort(key=lambda x: x["bbox"][0])
    return rows


def _write_page_body(doc, body_blocks, margins, page_w, page_h, base_style):
    """
    Lays body text out where it sits in the PDF. Every paragraph uses an exact line
    height and its space-before is computed from the PDF baseline against a running
    cursor, so small font-metric differences never accumulate down the page.
    """
    from docx.enum.text import WD_TAB_ALIGNMENT

    content_left = margins["left"]
    content_right = page_w - margins["right"]
    content_w = max(content_right - content_left, 1)
    has_ink = margins["has_ink"]
    base_size = base_style["size"] if base_style else 11.0
    blank_h = round(max(base_size * 1.25, 12.0), 1)

    def blank_paragraph():
        p = doc.add_paragraph()
        pf = p.paragraph_format
        pf.space_before = Pt(0)
        pf.space_after = Pt(0)
        pf.line_spacing = Pt(blank_h)
        pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        return p

    cursor = margins["top"]
    for row in _group_rows(body_blocks):
        first = row[0]
        x0 = first["bbox"][0]
        x1 = max(b["bbox"][2] for b in row)
        pitch = round(max(_line_pitch(b) for b in row), 1)
        baseline = first["lines"][0]["spans"][0]["origin"][1]
        target_top = baseline - ASCENT * pitch
        gap = target_top - cursor

        # Truly empty stretches become blank lines: writable spaces. Stretches with
        # artwork in them (signatures, stamps, QR codes) stay as plain spacing.
        if gap > blank_h * 2.5 and not has_ink(cursor + 2, target_top - 2, content_left, content_right):
            n = min(int(gap // blank_h) - 1, 40)
            for _ in range(n):
                blank_paragraph()
            cursor += n * blank_h
            gap = target_top - cursor

        p = doc.add_paragraph()
        pf = p.paragraph_format
        actual_top = cursor + max(gap, 0.0)
        pf.space_before = Pt(round(max(gap, 0.0), 1))
        pf.space_after = Pt(0)
        pf.line_spacing = Pt(pitch)
        pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
        pf.widow_control = False

        bw = x1 - x0
        centre_off = abs((x0 + x1) / 2 - (content_left + content_w / 2))
        if len(row) == 1 and centre_off < page_w * 0.03 and bw < content_w * 0.9 and x0 - content_left > page_w * 0.05:
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        elif len(row) == 1 and abs(x1 - content_right) < page_w * 0.03 and x0 - content_left > content_w * 0.35:
            p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        else:
            pf.left_indent = Pt(round(max(0.0, x0 - content_left), 1))
            reflows = "[" in first["text"] and "]" in first["text"]
            if reflows and len(first["lines"]) > 1 and content_right - x1 > 18:
                pf.right_indent = Pt(round(content_right - x1 - 6, 1))

        for b in row[1:]:
            bx0, bx1 = b["bbox"][0], b["bbox"][2]
            if abs(bx1 - content_right) < page_w * 0.03 and len(b["lines"]) == 1:
                pf.tab_stops.add_tab_stop(Pt(round(content_w - max(0.0, x0 - content_left), 1)),
                                          WD_TAB_ALIGNMENT.RIGHT)
            else:
                pf.tab_stops.add_tab_stop(Pt(round(bx0 - x0, 1)), WD_TAB_ALIGNMENT.LEFT)

        if len(row) == 1:
            b = row[0]
            reflow = "[" in b["text"] and "]" in b["text"]
            for piece in _block_runs(b, reflow):
                run = p.add_run(piece["text"])
                _apply_run_style(run, piece["style"])
        else:
            # Columns: interleave line k of every block, separated by tabs.
            n_lines = len(row[0]["lines"])
            for k in range(n_lines):
                for i, b in enumerate(row):
                    if i > 0:
                        p.add_run("\t")
                    pieces = _merge_spans(b["lines"][k]["spans"])
                    if pieces:
                        pieces[-1]["text"] = pieces[-1]["text"].rstrip(" ")
                    for piece in pieces:
                        _apply_run_style(p.add_run(piece["text"]), piece["style"])
                if k < n_lines - 1:
                    p.add_run("\n")

        cursor = actual_top + pitch * max(len(b["lines"]) for b in row)

    # Writable space after the existing text (or the whole body of a blank page),
    # but only if it fits - otherwise it would spill onto an extra page.
    if not body_blocks or (page_h - margins["bottom"]) - cursor >= blank_h + 6:
        blank_paragraph()


def _fold_section_break(doc):
    """
    python-docx ends a section with a new empty paragraph holding the break; that
    paragraph takes a line and can push a full page over. Move the break onto the
    previous paragraph instead.
    """
    body = doc.element.body
    paras = [c for c in body.iterchildren() if c.tag == qn("w:p")]
    if len(paras) < 2:
        return
    brk, prev = paras[-1], paras[-2]
    sect = brk.find(qn("w:pPr") + "/" + qn("w:sectPr"))
    if sect is None or prev.find(qn("w:pPr") + "/" + qn("w:sectPr")) is not None:
        return
    ppr = prev.find(qn("w:pPr"))
    if ppr is None:
        ppr = prev.makeelement(qn("w:pPr"), {})
        prev.insert(0, ppr)
    ppr.append(sect)
    body.remove(brk)


def convert_pdf_to_docx(pdf_path: str, output_docx_path: str) -> str:
    """Imports a PDF as an editable, design-preserving DOCX template."""
    try:
        pdf = pymupdf.open(pdf_path)
    except Exception as e:
        raise PdfImportError(f"This file could not be opened as a PDF ({e}).")
    try:
        if pdf.needs_pass:
            raise PdfImportError("This PDF is password-protected. Remove the password and upload it again.")
        if pdf.page_count == 0:
            raise PdfImportError("This PDF has no pages.")
        if pdf.page_count > MAX_PAGES:
            raise PdfImportError(
                f"This PDF has {pdf.page_count} pages. Templates of up to {MAX_PAGES} pages are supported."
            )

        dpi = 150 if pdf.page_count <= 5 else 120 if pdf.page_count <= 20 else 96
        pages = []
        all_body = []
        all_text = []
        for i, page in enumerate(pdf):
            blocks = _page_text_blocks(page)
            body, chrome = _classify_blocks(blocks, page)
            pages.append((page, body, chrome))
            all_body.extend(body)
            all_text.extend(blocks)

        base_style = _dominant_style(all_body) or _dominant_style(all_text)
        if not all_body:
            base_style = {"font": "Calibri", "size": 11.0}

        out = docx.Document()
        normal = out.styles["Normal"]
        if base_style:
            normal.font.name = base_style["font"]
            normal.font.size = Pt(base_style["size"])
        normal.paragraph_format.space_after = Pt(0)
        normal.paragraph_format.space_before = Pt(0)
        # Remove the default empty paragraph so the first page starts clean.
        for p in list(out.paragraphs):
            p._p.getparent().remove(p._p)

        for i, (page, body, chrome) in enumerate(pages):
            pw, ph = page.rect.width, page.rect.height
            image, _ext, mask = _render_artwork(pdf, i, body, dpi)
            margins = _fit_margins(mask, pw, ph, body)

            if i == 0:
                section = out.sections[0]
            else:
                section = out.add_section(WD_SECTION.NEW_PAGE)
                _fold_section_break(out)
            section.page_width = Pt(pw)
            section.page_height = Pt(ph)
            section.top_margin = Pt(margins["top"])
            section.bottom_margin = Pt(margins["bottom"])
            section.left_margin = Pt(margins["left"])
            section.right_margin = Pt(margins["right"])
            section.header_distance = Pt(0)
            section.footer_distance = Pt(0)
            if margins["has_art"] or chrome:
                _set_background(section, image, pw, ph)
            elif i > 0:
                section.header.is_linked_to_previous = False

            _write_page_body(out, body, margins, pw, ph, base_style)

        out.save(output_docx_path)
        return output_docx_path
    finally:
        pdf.close()
