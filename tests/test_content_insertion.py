"""
Free-text insertion into templates: blank letterheads, gaps between existing text,
stand-alone [Body] markers and multi-line placeholder values.
"""

import os
import docx
from docx.shared import Pt
import pytest

from backend.processor import (
    scan_docx_template,
    generate_document,
    render_html_preview,
    parse_content_blocks,
    parse_inline_markup,
    W_NS,
)
from tests.test_security_and_features import _all_preview_html

W = "{%s}" % W_NS


def _blank_letterhead(path):
    d = docx.Document()
    d.styles["Normal"].font.name = "Georgia"
    d.styles["Normal"].font.size = Pt(12)
    d.sections[0].header.paragraphs[0].text = "ACME HOLDINGS LTD - 12 Ring Road, Accra"
    d.sections[0].footer.paragraphs[0].text = "www.acme.example  |  Registered in Ghana"
    for _ in range(6):
        p = d.add_paragraph()
        p.paragraph_format.left_indent = Pt(18)
    d.save(path)
    return path


def _letter_with_gap(path):
    d = docx.Document()
    d.add_paragraph("Dear [Client Name],")
    for _ in range(3):
        d.add_paragraph()
    d.add_paragraph("Yours faithfully,")
    d.add_paragraph("[Sender Name]")
    d.save(path)
    return path


def _body_marker(path):
    d = docx.Document()
    d.add_paragraph("MEMO")
    d.add_paragraph("[Body]")
    d.add_paragraph("Regards, [Sender Name]")
    d.save(path)
    return path


def _body_texts(path):
    return [p.text for p in docx.Document(path).paragraphs]


def test_parse_content_blocks_markup():
    blocks = parse_content_blocks("\n# Title\nPlain **bold** and *ital*\n\n- one\n2. two\n\n")
    assert [b["kind"] for b in blocks] == ["h1", "p", "blank", "bullet", "number"]
    spans = parse_inline_markup("Plain **bold** and *ital* snake_case_name 2*3*4")
    assert {"text": "bold", "bold": True, "italic": False} in spans
    assert {"text": "ital", "bold": False, "italic": True} in spans
    assert "".join(s["text"] for s in spans).endswith("snake_case_name 2*3*4")


def test_blank_letterhead_gets_body_slot_and_keeps_header(tmp_path):
    tpl = _blank_letterhead(str(tmp_path / "letterhead.docx"))
    scan = scan_docx_template(tpl)
    assert scan["is_blank_body"] is True
    slots = scan["content_slots"]
    assert len(slots) == 1 and slots[0]["primary"] and slots[0]["label"] == "Document body"

    out = str(tmp_path / "out.docx")
    text = "# Quarterly Notice\n\nDear Partner,\n\nWe are **pleased** to confirm:\n- Item one\n- Item two"
    generate_document(tpl, out, {}, insertions={slots[0]["id"]: text})

    result = docx.Document(out)
    texts = [p.text for p in result.paragraphs]
    assert texts == ["Quarterly Notice", "", "Dear Partner,", "", "We are pleased to confirm:",
                     "•\tItem one", "•\tItem two"]
    # Header/footer letterhead untouched.
    assert "ACME HOLDINGS" in result.sections[0].header.paragraphs[0].text
    assert "www.acme.example" in result.sections[0].footer.paragraphs[0].text
    # Body paragraphs keep the template's indent; bullets hang past it.
    assert result.paragraphs[2].paragraph_format.left_indent == Pt(18)
    bullet_ind = result.paragraphs[5]._p.find(f"{W}pPr/{W}ind")
    assert bullet_ind.get(f"{W}left") == str(360 + 720) and bullet_ind.get(f"{W}hanging") == "360"
    # Bold span and heading are real bold runs.
    assert any(r.bold and r.text == "pleased" for r in result.paragraphs[4].runs)
    assert result.paragraphs[0].runs[0].bold


def test_gap_between_text_is_filled_with_breathing_room(tmp_path):
    tpl = _letter_with_gap(str(tmp_path / "letter.docx"))
    scan = scan_docx_template(tpl)
    gap = next(s for s in scan["content_slots"] if s["kind"] == "gap")
    assert gap["primary"] and "Dear [Client Name]" in gap["label"] and "Yours faithfully" in gap["label"]
    assert any(s["id"] == "end" for s in scan["content_slots"])

    out = str(tmp_path / "out.docx")
    generate_document(
        tpl, out,
        {"[Client Name]": "Ama Mensah", "[Sender Name]": "Kofi Boateng"},
        insertions={gap["id"]: "Thank you, [Client Name], for your order.\nIt ships Monday."},
    )
    assert _body_texts(out) == [
        "Dear Ama Mensah,", "", "Thank you, Ama Mensah, for your order.", "It ships Monday.",
        "", "Yours faithfully,", "Kofi Boateng",
    ]


def test_start_and_end_slots(tmp_path):
    tpl = _body_marker(str(tmp_path / "memo.docx"))
    out = str(tmp_path / "out.docx")
    generate_document(tpl, out, {}, insertions={"start": "Confidential", "end": "P.S. see attached"})
    texts = _body_texts(out)
    assert texts[0] == "Confidential" and texts[1] == "MEMO"
    assert texts[-1] == "P.S. see attached"


def test_standalone_marker_expands_into_paragraphs(tmp_path):
    tpl = _body_marker(str(tmp_path / "memo.docx"))
    scan = scan_docx_template(tpl)
    body = next(p for p in scan["placeholders"] if p["raw"] == "[Body]")
    assert body["multiline"] and body["standalone"]

    out = str(tmp_path / "out.docx")
    generate_document(tpl, out, {"[Body]": "Line one for [Sender Name]\n\n- point", "[Sender Name]": "Kofi"})
    assert _body_texts(out) == ["MEMO", "Line one for Kofi", "", "•\tpoint", "Regards, Kofi"]


def test_inline_multiline_value_uses_line_breaks(tmp_path):
    tpl = _letter_with_gap(str(tmp_path / "letter.docx"))
    out = str(tmp_path / "out.docx")
    generate_document(tpl, out, {"[Client Name]": "Ama Mensah\nHead of Procurement",
                                  "[Sender Name]": "Kofi Boateng\nManaging Director"})
    paras = docx.Document(out).paragraphs
    # Inline field: a real line break inside the same paragraph.
    assert paras[0].text == "Dear Ama Mensah\nHead of Procurement,"
    assert paras[0]._p.findall(f".//{W}br")
    # Field alone on its line: becomes proper paragraphs.
    assert [p.text for p in paras[-2:]] == ["Kofi Boateng", "Managing Director"]


def test_preview_shows_slots_and_inserted_text(tmp_path):
    tpl = _letter_with_gap(str(tmp_path / "letter.docx"))
    gap_id = next(s["id"] for s in scan_docx_template(tpl)["content_slots"] if s["kind"] == "gap")
    empty = render_html_preview(tpl)
    assert any(e["type"] == "slot" and e["slot_id"] == gap_id and not e["filled"] for e in empty)

    filled = render_html_preview(
        tpl, {"[Client Name]": "Ama"},
        insertions={gap_id: "Hello **<b>x</b>** [Client Name]"},
    )
    slot = next(e for e in filled if e.get("slot_id") == gap_id)
    assert slot["filled"]
    html = slot["blocks"][0]["html"]
    assert "<strong>&lt;b&gt;x&lt;/b&gt;</strong>" in html
    assert 'class="doc-filled"' in html and "Ama" in html
    for chunk in _all_preview_html(filled):
        assert "<b>" not in chunk


def test_generated_docx_opens_in_word_order(tmp_path):
    """pPr/rPr children must follow schema order or Word reports the file as corrupt."""
    from backend.processor import _PPR_ORDER, _RPR_ORDER
    tpl = _blank_letterhead(str(tmp_path / "letterhead.docx"))
    slot = scan_docx_template(tpl)["content_slots"][0]["id"]
    out = str(tmp_path / "out.docx")
    generate_document(tpl, out, {}, insertions={slot: "## Head\n- **b** *i*\n\nText"})
    root = docx.Document(out).element.body
    for props, order in (("pPr", _PPR_ORDER), ("rPr", _RPR_ORDER)):
        for el in root.iter(f"{W}{props}"):
            names = [c.tag.split("}")[1] for c in el]
            ranks = [order.index(n) for n in names if n in order]
            assert ranks == sorted(ranks), (props, names)
