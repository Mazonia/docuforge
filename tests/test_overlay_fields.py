"""
Tests for movable overlay fields (references, serials, dates, body box).

Each overlay field must become an absolutely-positioned text frame (<w:framePr>)
placed where the user dropped it, with any [placeholders] in its text filled, and
without disturbing the rest of the template.
"""

import os
import docx

from backend.processor import (
    generate_document,
    get_page_dimensions,
    apply_overlay_fields,
    W_NS,
)

SAMPLE = os.path.join(
    os.path.dirname(__file__), "..", "backend", "samples",
    "Nova Vanguard Space Ranger Contract.docx",
)


def _w(tag):
    return f"{{{W_NS}}}{tag}"


def _frames(doc):
    return doc.element.body.findall(f".//{_w('framePr')}")


def test_page_dimensions_default_letter():
    doc = docx.Document(SAMPLE)
    dims = get_page_dimensions(doc)
    assert dims["width"] > 0 and dims["height"] > 0
    # US Letter-ish templates sit in a sane twip range.
    assert 10000 <= dims["width"] <= 17000
    assert 13000 <= dims["height"] <= 21000


def test_overlay_field_creates_positioned_frame(tmp_path):
    out = str(tmp_path / "overlay.docx")
    fields = [{
        "id": "ref1",
        "kind": "reference",
        "label": "Our Ref:",
        "text": "DF/2026/014",
        "align": "right",
        "xPct": 60,
        "yPct": 18,
        "wPct": 35,
    }]
    generate_document(SAMPLE, out, {}, overlay_fields=fields)
    doc = docx.Document(out)
    frames = _frames(doc)
    assert len(frames) == 1
    frame = frames[0]
    assert frame.get(_w("vAnchor")) == "page"
    assert frame.get(_w("hAnchor")) == "page"
    # x/y land near the requested percentage of the page.
    dims = get_page_dimensions(doc)
    assert abs(int(frame.get(_w("x"))) - round(0.60 * dims["width"])) <= 2
    assert abs(int(frame.get(_w("y"))) - round(0.18 * dims["height"])) <= 2
    full = "\n".join(p.text for p in doc.paragraphs)
    assert "Our Ref:" in full
    assert "DF/2026/014" in full


def test_overlay_placeholders_are_filled(tmp_path):
    out = str(tmp_path / "overlay_ph.docx")
    fields = [{
        "id": "serial",
        "kind": "serial",
        "label": "Serial No.",
        "text": "[Serial]",
        "align": "left",
        "xPct": 8, "yPct": 12, "wPct": 40,
    }]
    generate_document(SAMPLE, out, {"[Serial]": "SN-99812"}, overlay_fields=fields)
    doc = docx.Document(out)
    full = "\n".join(p.text for p in doc.paragraphs)
    assert "SN-99812" in full
    assert "[Serial]" not in full


def test_multiline_overlay_uses_line_breaks(tmp_path):
    out = str(tmp_path / "overlay_multi.docx")
    fields = [{
        "id": "addr",
        "kind": "custom",
        "label": "",
        "text": "Galactic Council HQ\nSector 4, Kepler Outpost\nDeep Space",
        "align": "left",
        "xPct": 8, "yPct": 30, "wPct": 45,
    }]
    generate_document(SAMPLE, out, {}, overlay_fields=fields)
    doc = docx.Document(out)
    # The frame paragraph should carry <w:br/> line breaks for each extra line.
    frame_paras = [p for p in doc.paragraphs if p._element.find(f".//{_w('framePr')}") is not None]
    assert frame_paras, "expected a framed paragraph"
    brs = frame_paras[0]._element.findall(f".//{_w('br')}")
    assert len(brs) >= 2


def test_empty_overlay_fields_are_skipped(tmp_path):
    out = str(tmp_path / "overlay_empty.docx")
    fields = [
        {"id": "x", "kind": "custom", "label": "", "text": "   ", "xPct": 5, "yPct": 5, "wPct": 20},
        {"id": "y", "kind": "reference", "label": "Ref", "text": "R-1", "xPct": 5, "yPct": 5, "wPct": 20},
    ]
    generate_document(SAMPLE, out, {}, overlay_fields=fields)
    doc = docx.Document(out)
    assert len(_frames(doc)) == 1


def test_no_overlay_fields_leaves_document_frame_free(tmp_path):
    out = str(tmp_path / "plain.docx")
    generate_document(SAMPLE, out, {})
    doc = docx.Document(out)
    assert len(_frames(doc)) == 0
