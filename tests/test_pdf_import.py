"""
PDF templates: the design must survive (page artwork as a behind-text background),
body text and [placeholders] must become editable, and empty areas must become
writable spaces.
"""

import os
import docx
import pymupdf
from docx.oxml.ns import qn
from fastapi.testclient import TestClient

from backend.main import app
from backend.processor import convert_pdf_to_docx, scan_docx_template, generate_document, render_html_preview


def _letterhead_pdf(path):
    d = pymupdf.open()
    page = d.new_page(width=595, height=842)
    page.draw_rect(pymupdf.Rect(0, 0, 595, 70), color=(0.05, 0.15, 0.3), fill=(0.05, 0.15, 0.3))
    page.draw_rect(pymupdf.Rect(0, 70, 28, 842), color=(0.9, 0.7, 0), fill=(0.9, 0.7, 0))
    page.insert_text((60, 105), "ACME HOLDINGS", fontsize=18, fontname="hebo")
    page.draw_rect(pymupdf.Rect(0, 790, 595, 842), color=(0.05, 0.15, 0.3), fill=(0.05, 0.15, 0.3))
    page.insert_text((60, 775), "info@acme.example  |  +233 30 000 0000", fontsize=8, fontname="helv")
    d.save(path)
    return path


def _letter_pdf(path):
    d = pymupdf.open()
    page = d.new_page(width=595, height=842)
    page.draw_rect(pymupdf.Rect(0, 0, 595, 60), color=(0.1, 0.4, 0.5), fill=(0.1, 0.4, 0.5))
    page.insert_text((72, 150), "Our Ref: ACME/2026/14", fontsize=10, fontname="helv")
    page.insert_text((460, 150), "2nd August, 2026", fontsize=10, fontname="helv")
    page.insert_text((72, 200), "Dear [Client Name],", fontsize=11, fontname="tiro")
    page.insert_text((72, 420), "Yours faithfully,", fontsize=11, fontname="tiro")
    page.insert_text((72, 450), "[Sender Name]", fontsize=11, fontname="tibo")
    d.save(path)
    return path


def _header_anchor(doc_path):
    d = docx.Document(doc_path)
    header = d.sections[0].header
    return header._element.find(".//" + qn("wp:anchor"))


def test_letterhead_pdf_keeps_design_and_becomes_writable(tmp_path):
    out = convert_pdf_to_docx(_letterhead_pdf(str(tmp_path / "lh.pdf")), str(tmp_path / "lh.docx"))
    d = docx.Document(out)
    sec = d.sections[0]
    assert round(sec.page_width.pt) == 595 and round(sec.page_height.pt) == 842

    # Artwork (bands + letterhead text) is one behind-text, page-anchored picture.
    anchor = _header_anchor(out)
    assert anchor is not None and anchor.get("behindDoc") == "1"
    assert anchor.find(qn("wp:positionH")).get("relativeFrom") == "page"

    # Margins clear the coloured bands and the side stripe.
    assert sec.top_margin.pt > 105 and sec.left_margin.pt > 28 and sec.bottom_margin.pt > 842 - 775

    scan = scan_docx_template(out)
    assert scan["is_blank_body"] and scan["word_count"] == 0
    assert [s["label"] for s in scan["content_slots"]] == ["Document body"]

    filled = str(tmp_path / "filled.docx")
    generate_document(out, filled, {}, insertions={scan["content_slots"][0]["id"]: "Dear Partner,\n\nWelcome."})
    texts = [p.text for p in docx.Document(filled).paragraphs]
    assert texts == ["Dear Partner,", "", "Welcome."]
    assert _header_anchor(filled) is not None

    preview = render_html_preview(out)
    assert preview[0]["type"] == "image" and "PDF" in preview[0].get("label", "")


def test_letter_pdf_text_is_editable_with_fields_rows_and_gaps(tmp_path):
    out = convert_pdf_to_docx(_letter_pdf(str(tmp_path / "letter.pdf")), str(tmp_path / "letter.docx"))
    scan = scan_docx_template(out)
    raws = {p["raw"] for p in scan["placeholders"]}
    assert {"[Client Name]", "[Sender Name]"} <= raws

    d = docx.Document(out)
    texts = [p.text for p in d.paragraphs]
    # 'Our Ref' and the date share a line in the PDF -> one paragraph with a tab.
    assert "Our Ref: ACME/2026/14\t2nd August, 2026" in texts
    # The empty stretch between salutation and closing became blank, writable lines.
    gap = next(s for s in scan["content_slots"] if s["primary"])
    assert "Dear [Client Name]" in gap["label"] and "Yours faithfully" in gap["label"]
    assert gap["kind"] == "gap" and gap["blank_lines"] >= 5

    filled = str(tmp_path / "filled.docx")
    generate_document(out, filled, {"[Client Name]": "Ama Mensah", "[Sender Name]": "Kofi Boateng"},
                      insertions={gap["id"]: "Thank you for your order."})
    ftexts = [p.text for p in docx.Document(filled).paragraphs if p.text]
    assert ftexts[1:5] == ["Dear Ama Mensah,", "Thank you for your order.", "Yours faithfully,", "Kofi Boateng"]
    # The salutation keeps the PDF's serif font via a Word-installed equivalent.
    dear = next(p for p in docx.Document(filled).paragraphs if p.text.startswith("Dear"))
    assert dear.runs[0].font.name == "Times New Roman"


def test_multi_page_pdf_makes_one_section_per_page_without_extra_paragraphs(tmp_path):
    d = pymupdf.open()
    for i in range(3):
        pg = d.new_page()
        pg.insert_text((72, 100), f"Page {i + 1} heading", fontsize=14)
    src = str(tmp_path / "three.pdf")
    d.save(src)
    out = convert_pdf_to_docx(src, str(tmp_path / "three.docx"))
    doc = docx.Document(out)
    assert len(doc.sections) == 3
    # Section breaks ride on existing paragraphs instead of adding break-only lines.
    breaks = [p for p in doc.paragraphs if p._p.find(qn("w:pPr") + "/" + qn("w:sectPr")) is not None]
    assert len(breaks) == 2
    assert len(doc.paragraphs) == 3 * 2  # heading + trailing writable line per page
    assert [p.text for p in doc.paragraphs if p.text] == ["Page 1 heading", "Page 2 heading", "Page 3 heading"]


def test_upload_reports_unusable_pdfs_clearly(tmp_path):
    client = TestClient(app)
    locked = str(tmp_path / "locked.pdf")
    d = pymupdf.open()
    d.new_page().insert_text((72, 72), "secret")
    d.save(locked, encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="pw", owner_pw="pw")
    with open(locked, "rb") as f:
        r = client.post("/api/upload", files={"file": ("locked.pdf", f, "application/pdf")})
    assert r.status_code == 400 and "password" in r.json()["detail"].lower()

    with open(_letterhead_pdf(str(tmp_path / "ok.pdf")), "rb") as f:
        r = client.post("/api/upload", files={"file": ("ok_letterhead.pdf", f, "application/pdf")})
    assert r.status_code == 200
    body = r.json()
    assert body["converted_from_pdf"] and body["is_blank_body"] and body["content_slots"]

    broken = str(tmp_path / "broken.pdf")
    with open(broken, "wb") as f:
        f.write(b"%PDF-1.4 this is not really a pdf")
    with open(broken, "rb") as f:
        r = client.post("/api/upload", files={"file": ("broken.pdf", f, "application/pdf")})
    assert r.status_code == 400 and r.json()["detail"]
