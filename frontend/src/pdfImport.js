/**
 * In-browser PDF -> DOCX template import (mirrors backend/pdf_import.py).
 *
 * Each PDF page becomes a Word section of the same size. The page artwork (logos,
 * colour bands, the letterhead's own header/footer text) is rendered to an image
 * anchored behind the text, so the design looks exactly like the PDF. Body text and
 * any [Placeholder] become real, editable Word paragraphs placed where they were,
 * and empty stretches become blank lines that DocuForge offers as writable spaces.
 *
 * pdf.js is loaded on demand, only when a PDF is uploaded.
 */
import JSZip from 'jszip';

const MAX_PAGES = 100;
const HEADER_BAND = 0.15;
const FOOTER_BAND = 0.85;
const MIN_MARGIN = 36;
const PAD = 14;
const ASCENT = 0.8;
const EMU_PER_PT = 12700;

const FONT_EQUIVALENTS = [
  [/^(times|nimbusrom|nimbusroman|texgyretermes|liberationserif|tinos|cmr|lmroman|computermodern|ptm|utm|stix|cmbx|cmti|cmsl)/, 'Times New Roman'],
  [/^(helvetica|arial|nimbussan|nimbussans|liberationsans|arimo|texgyreheros|phv|uhv|cmss|lmsans)/, 'Arial'],
  [/^(courier|nimbusmon|nimbusmono|liberationmono|cousine|cmtt|lmmono|pcr)/, 'Courier New'],
  [/^(symbol|cmsy|cmmi|msam|msbm)/, 'Symbol'],
  [/^(zapfdingbats|dingbats)/, 'Wingdings'],
];

let pdfjsPromise = null;
async function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const pdfjs = await import('pdfjs-dist');
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

// ---------------------------------------------------------------------------
// Fonts & text
// ---------------------------------------------------------------------------

function stripFontName(name) {
  let n = String(name || '').replace(/^[A-Z]{6}\+/, '');
  n = n.replace(/[-,](Bold|Italic|Oblique|Regular|Medium|Light|Semibold|SemiBold|Black|Heavy|Thin|ExtraBold|ExtraLight|Book|Roman|MT|PS|BoldItalic|BoldOblique|LightItalic|MediumItalic|SemiBoldItalic)+.*$/, '');
  n = n.replace(/(MT|PS|PSMT)$/, '');
  n = n.replace(/(?<=[a-z])(?=[A-Z])/g, ' ').trim();
  return n || 'Calibri';
}

export function wordFont(rawName) {
  const name = stripFontName(rawName);
  const key = name.replace(/[\s_-]/g, '').toLowerCase();
  for (const [re, target] of FONT_EQUIVALENTS) if (re.test(key)) return target;
  if (/^(sans-serif|sans)$/i.test(name)) return 'Arial';
  if (/^serif$/i.test(name)) return 'Times New Roman';
  if (/^monospace$/i.test(name)) return 'Courier New';
  return name;
}

const xmlEscape = (t) => String(t)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const tw = (pt) => Math.round(pt * 20);

function styleKey(s) {
  return `${s.font}|${s.size}|${s.bold}|${s.italic}|${s.color}`;
}

// ---------------------------------------------------------------------------
// Canvas helpers
// ---------------------------------------------------------------------------

function luminance(r, g, b) { return 0.299 * r + 0.587 * g + 0.114 * b; }

/** Median colour of the pixels just outside a box: what the paper looks like there. */
function surroundColor(ctx, x, y, w, h, cw, ch) {
  const samples = [];
  const push = (px, py) => {
    if (px < 0 || py < 0 || px >= cw || py >= ch) return;
    const d = ctx.getImageData(px, py, 1, 1).data;
    samples.push([d[0], d[1], d[2]]);
  };
  const steps = 8;
  for (let i = 0; i <= steps; i += 1) {
    const sx = Math.round(x + (w * i) / steps);
    const sy = Math.round(y + (h * i) / steps);
    push(sx, Math.round(y - 2)); push(sx, Math.round(y + h + 2));
    push(Math.round(x - 2), sy); push(Math.round(x + w + 2), sy);
  }
  if (!samples.length) return 'rgb(255,255,255)';
  samples.sort((a, b) => luminance(...a) - luminance(...b));
  const m = samples[Math.floor(samples.length / 2)];
  return `rgb(${m[0]},${m[1]},${m[2]})`;
}

function eraseBoxes(ctx, boxes, scale, cw, ch) {
  for (const b of boxes) {
    const x = b.x0 * scale - 1.5;
    const y = b.y0 * scale - 1.5;
    const w = (b.x1 - b.x0) * scale + 3;
    const h = (b.y1 - b.y0) * scale + 3;
    ctx.fillStyle = surroundColor(ctx, x, y, w, h, cw, ch);
    ctx.fillRect(x, y, w, h);
  }
}

/** Darkest colour inside a text box at its baseline region: the text colour. */
function textColor(ctx, box, scale, cw, ch) {
  let best = null;
  let bestL = 999;
  const x0 = Math.max(0, Math.floor(box.x0 * scale));
  const x1 = Math.min(cw - 1, Math.ceil(box.x1 * scale));
  const y0 = Math.max(0, Math.floor(box.y0 * scale));
  const y1 = Math.min(ch - 1, Math.ceil(box.y1 * scale));
  if (x1 <= x0 || y1 <= y0) return '000000';
  const data = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
  for (let i = 0; i < data.length; i += 4 * 3) {
    const l = luminance(data[i], data[i + 1], data[i + 2]);
    if (l < bestL) { bestL = l; best = [data[i], data[i + 1], data[i + 2]]; }
  }
  if (!best || bestL < 60) return '000000';
  return best.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function inkMask(canvas, pageW, pageH) {
  const w = Math.max(8, Math.round(pageW / 3));
  const h = Math.max(8, Math.round(pageH / 3));
  const small = document.createElement('canvas');
  small.width = w; small.height = h;
  const sctx = small.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(canvas, 0, 0, w, h);
  const data = sctx.getImageData(0, 0, w, h).data;
  const ink = new Uint8Array(w * h);
  let total = 0;
  for (let i = 0; i < w * h; i += 1) {
    if (luminance(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) < 238) { ink[i] = 1; total += 1; }
  }
  return { ink, w, h, total, sx: pageW / w, sy: pageH / h };
}

function maskHasInk(mask, yTop, yBottom, xLeft, xRight) {
  const ya = Math.max(0, Math.floor(yTop / mask.sy));
  const yb = Math.min(mask.h, Math.floor(yBottom / mask.sy) + 1);
  const xa = Math.max(0, Math.floor(xLeft / mask.sx));
  const xb = Math.min(mask.w, Math.floor(xRight / mask.sx) + 1);
  for (let y = ya; y < yb; y += 1) for (let x = xa; x < xb; x += 1) if (mask.ink[y * mask.w + x]) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Layout analysis (same rules as the Python importer)
// ---------------------------------------------------------------------------

function buildLines(items) {
  // items: {str, x0, x1, baseline, size, style}
  const sorted = [...items].sort((a, b) => a.baseline - b.baseline || a.x0 - b.x0);
  const lines = [];
  for (const it of sorted) {
    const line = lines.find((l) =>
      Math.abs(l.baseline - it.baseline) < it.size * 0.35 &&
      it.x0 >= l.x1 - it.size * 0.5 && it.x0 - l.x1 < it.size * 1.6
    );
    if (line) {
      const gap = it.x0 - line.x1;
      const last = line.spans[line.spans.length - 1];
      const needsSpace = gap > it.size * 0.15 && !/\s$/.test(last.text) && !/^\s/.test(it.str);
      const text = (needsSpace ? ' ' : '') + it.str;
      if (styleKey(last.style) === styleKey(it.style)) last.text += text;
      else line.spans.push({ text, style: it.style });
      line.x1 = Math.max(line.x1, it.x1);
      line.top = Math.min(line.top, it.baseline - it.size * 0.85);
      line.bottom = Math.max(line.bottom, it.baseline + it.size * 0.22);
      line.size = Math.max(line.size, it.size);
    } else {
      lines.push({
        baseline: it.baseline, x0: it.x0, x1: it.x1, size: it.size,
        top: it.baseline - it.size * 0.85, bottom: it.baseline + it.size * 0.22,
        spans: [{ text: it.str, style: it.style }],
      });
    }
  }
  lines.forEach((l) => { l.text = l.spans.map((s) => s.text).join(''); });
  return lines.filter((l) => l.text.trim()).sort((a, b) => a.baseline - b.baseline || a.x0 - b.x0);
}

function buildBlocks(lines) {
  const blocks = [];
  for (const ln of lines) {
    const block = blocks.find((b) => {
      const last = b.lines[b.lines.length - 1];
      const vgap = ln.top - last.bottom;
      const sameCol = Math.abs(ln.x0 - b.x0) < ln.size * 2 || (ln.x0 < b.x1 && ln.x1 > b.x0);
      const similar = Math.max(ln.size, last.size) / Math.min(ln.size, last.size) < 1.3;
      return ln.baseline > last.baseline + last.size * 0.5 && vgap < ln.size * 0.8 && sameCol && similar;
    });
    if (block) {
      block.lines.push(ln);
      block.x0 = Math.min(block.x0, ln.x0); block.x1 = Math.max(block.x1, ln.x1);
      block.y1 = ln.bottom;
    } else {
      blocks.push({ lines: [ln], x0: ln.x0, x1: ln.x1, y0: ln.top, y1: ln.bottom });
    }
  }
  blocks.forEach((b) => { b.text = b.lines.map((l) => l.text).join('\n'); });
  return blocks.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

function fitMargins(mask, pageW, pageH, bodyBlocks) {
  let top = 72; let bottom = 72; let left = 72; let right = 72;
  const hasArt = mask.total > mask.w * mask.h * 0.002;
  if (hasArt) {
    const { w, h, ink, sx, sy } = mask;
    const c0 = Math.floor(w * 0.12); const c1 = Math.floor(w * 0.88);
    const rowInk = (y) => { for (let x = c0; x < c1; x += 1) if (ink[y * w + x]) return true; return false; };
    let topRow = -1;
    for (let y = 0; y < Math.floor(h * 0.35); y += 1) if (rowInk(y)) topRow = y;
    let bottomRow = -1;
    for (let y = h - 1; y >= Math.floor(h * 0.65); y -= 1) if (rowInk(y)) bottomRow = y;
    top = topRow >= 0 ? (topRow + 1) * sy + PAD : MIN_MARGIN;
    bottom = bottomRow >= 0 ? (h - bottomRow) * sy + PAD : MIN_MARGIN;
    const r0 = Math.max(0, Math.floor(top / sy));
    const r1 = Math.min(h, Math.floor((pageH - bottom) / sy));
    if (r1 > r0) {
      const colInk = (x) => { for (let y = r0; y < r1; y += 1) if (ink[y * w + x]) return true; return false; };
      let leftCol = -1;
      for (let x = 0; x < Math.floor(w * 0.3); x += 1) if (colInk(x)) leftCol = x;
      let rightCol = -1;
      for (let x = w - 1; x >= Math.floor(w * 0.7); x -= 1) if (colInk(x)) rightCol = x;
      left = leftCol >= 0 ? (leftCol + 1) * sx + PAD : 72;
      right = rightCol >= 0 ? (w - rightCol) * sx + PAD : 72;
    }
  }
  top = Math.max(top, MIN_MARGIN); bottom = Math.max(bottom, MIN_MARGIN);
  left = Math.max(left, MIN_MARGIN); right = Math.max(right, MIN_MARGIN);
  if (bodyBlocks.length) {
    left = Math.min(left, Math.min(...bodyBlocks.map((b) => b.x0)) - 1);
    right = Math.max(18, Math.min(right, pageW - Math.max(...bodyBlocks.map((b) => b.x1)) - 1) - 12);
    top = Math.min(top, Math.min(...bodyBlocks.map((b) => b.y0)) - 1);
    bottom = Math.max(18, Math.min(bottom, pageH - Math.max(...bodyBlocks.map((b) => b.y1)) - 2) - 30);
  }
  if (pageW - left - right < pageW * 0.35) { left = Math.max(MIN_MARGIN, pageW * 0.12); right = left; }
  if (pageH - top - bottom < pageH * 0.3) { top = Math.max(MIN_MARGIN, pageH * 0.1); bottom = top; }
  return { top: Math.max(top, 0), bottom: Math.max(bottom, 0), left: Math.max(left, 0), right: Math.max(right, 0), hasArt };
}

const hasField = (t) => t.includes('[') && t.includes(']');

function linePitch(block) {
  const size = Math.max(...block.lines.map((l) => l.size));
  if (block.lines.length >= 2) {
    const gaps = block.lines.slice(1).map((l, i) => l.baseline - block.lines[i].baseline).filter((g) => g > 0).sort((a, b) => a - b);
    if (gaps.length) return Math.max(gaps[Math.floor(gaps.length / 2)], size);
  }
  return size * 1.2;
}

function groupRows(blocks) {
  const rows = [];
  for (const b of blocks) {
    const prevRow = rows[rows.length - 1];
    if (prevRow) {
      const p = prevRow[0];
      const same = prevRow.every((x) => x.lines.length === b.lines.length) &&
        prevRow.every((x) => b.x0 >= x.x1 - 1 || b.x1 <= x.x0 + 1) &&
        p.lines.every((l, i) => Math.abs(l.baseline - b.lines[i].baseline) < b.lines[0].size * 0.35);
      if (same) { prevRow.push(b); continue; }
    }
    rows.push([b]);
  }
  rows.forEach((r) => r.sort((a, b) => a.x0 - b.x0));
  return rows;
}

// ---------------------------------------------------------------------------
// OOXML writers
// ---------------------------------------------------------------------------

function runXml(text, style) {
  const parts = String(text).split(/(\n|\t)/);
  const rpr = style
    ? `<w:rPr><w:rFonts w:ascii="${xmlEscape(style.font)}" w:hAnsi="${xmlEscape(style.font)}" w:eastAsia="${xmlEscape(style.font)}" w:cs="${xmlEscape(style.font)}"/>${style.bold ? '<w:b/><w:bCs/>' : ''}${style.italic ? '<w:i/><w:iCs/>' : ''}${style.color && style.color !== '000000' ? `<w:color w:val="${style.color}"/>` : ''}<w:sz w:val="${Math.round(style.size * 2)}"/><w:szCs w:val="${Math.round(style.size * 2)}"/></w:rPr>`
    : '';
  return parts.filter((p) => p !== '').map((p) => {
    if (p === '\n') return `<w:r>${rpr}<w:br/></w:r>`;
    if (p === '\t') return `<w:r>${rpr}<w:tab/></w:r>`;
    return `<w:r>${rpr}<w:t xml:space="preserve">${xmlEscape(p)}</w:t></w:r>`;
  }).join('');
}

function blockPieces(block, reflow) {
  const pieces = [];
  const width = Math.max(block.x1 - block.x0, 1);
  block.lines.forEach((ln, i) => {
    for (const s of ln.spans) {
      const last = pieces[pieces.length - 1];
      if (last && styleKey(last.style) === styleKey(s.style)) last.text += s.text;
      else pieces.push({ text: s.text, style: s.style });
    }
    if (i < block.lines.length - 1) {
      const wrapped = reflow && ln.x1 >= block.x1 - width * 0.12 && block.lines[i + 1].text.trim();
      const last = pieces[pieces.length - 1];
      last.text = last.text.replace(/ +$/, '') + (wrapped ? ' ' : '\n');
    }
  });
  return pieces;
}

function pageBodyXml(bodyBlocks, margins, pageW, pageH, baseSize) {
  const paras = [];
  const contentLeft = margins.left;
  const contentRight = pageW - margins.right;
  const contentW = Math.max(contentRight - contentLeft, 1);
  const blankH = Math.round(Math.max(baseSize * 1.25, 12) * 10) / 10;
  const blank = () => `<w:pPr><w:spacing w:before="0" w:after="0" w:line="${tw(blankH)}" w:lineRule="exact"/></w:pPr>`;

  let cursor = margins.top;
  for (const row of groupRows(bodyBlocks)) {
    const first = row[0];
    const x0 = first.x0;
    const x1 = Math.max(...row.map((b) => b.x1));
    const pitch = Math.round(Math.max(...row.map(linePitch)) * 10) / 10;
    const targetTop = first.lines[0].baseline - ASCENT * pitch;
    let gap = targetTop - cursor;
    if (gap > blankH * 2.5 && !maskHasInk(margins.mask, cursor + 2, targetTop - 2, contentLeft, contentRight)) {
      const n = Math.min(Math.floor(gap / blankH) - 1, 40);
      for (let i = 0; i < n; i += 1) paras.push({ ppr: blank(), runs: '' });
      cursor += n * blankH;
      gap = targetTop - cursor;
    }
    const actualTop = cursor + Math.max(gap, 0);

    let tabs = '';
    const tabStops = row.slice(1).map((b) => (
      Math.abs(b.x1 - contentRight) < pageW * 0.03 && b.lines.length === 1
        ? `<w:tab w:val="right" w:pos="${tw(contentW - Math.max(0, x0 - contentLeft))}"/>`
        : `<w:tab w:val="left" w:pos="${tw(b.x0 - x0)}"/>`
    ));
    if (tabStops.length) tabs = `<w:tabs>${tabStops.join('')}</w:tabs>`;

    let ind = '';
    let jc = '';
    const bw = x1 - x0;
    const centreOff = Math.abs((x0 + x1) / 2 - (contentLeft + contentW / 2));
    if (row.length === 1 && centreOff < pageW * 0.03 && bw < contentW * 0.9 && x0 - contentLeft > pageW * 0.05) {
      jc = '<w:jc w:val="center"/>';
    } else if (row.length === 1 && Math.abs(x1 - contentRight) < pageW * 0.03 && x0 - contentLeft > contentW * 0.35) {
      jc = '<w:jc w:val="right"/>';
    } else {
      const reflows = hasField(first.text);
      const rightInd = reflows && first.lines.length > 1 && contentRight - x1 > 18 ? contentRight - x1 - 6 : 0;
      ind = `<w:ind w:left="${tw(Math.max(0, x0 - contentLeft))}"${rightInd ? ` w:right="${tw(rightInd)}"` : ''}/>`;
    }
    const ppr = `<w:pPr><w:widowControl w:val="0"/>${tabs}<w:spacing w:before="${tw(Math.max(gap, 0))}" w:after="0" w:line="${tw(pitch)}" w:lineRule="exact"/>${ind}${jc}</w:pPr>`;

    let runs = '';
    if (row.length === 1) {
      runs = blockPieces(first, hasField(first.text)).map((p) => runXml(p.text, p.style)).join('');
    } else {
      const n = row[0].lines.length;
      for (let k = 0; k < n; k += 1) {
        row.forEach((b, i) => {
          if (i > 0) runs += runXml('\t', b.lines[k].spans[0].style);
          const spans = b.lines[k].spans.map((s) => ({ ...s }));
          if (spans.length) spans[spans.length - 1].text = spans[spans.length - 1].text.replace(/ +$/, '');
          runs += spans.map((s) => runXml(s.text, s.style)).join('');
        });
        if (k < n - 1) runs += runXml('\n', row[0].lines[k].spans[0].style);
      }
    }
    paras.push({ ppr, runs });
    cursor = actualTop + pitch * Math.max(...row.map((b) => b.lines.length));
  }
  if (!bodyBlocks.length || (pageH - margins.bottom) - cursor >= blankH + 6) paras.push({ ppr: blank(), runs: '' });
  return paras;
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
  + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
  + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
  + 'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

function headerXml(index, imageRid, pageW, pageH) {
  if (!imageRid) return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p></w:hdr>`;
  const cx = Math.round(pageW * EMU_PER_PT);
  const cy = Math.round(pageH * EMU_PER_PT);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr><w:r><w:rPr><w:sz w:val="2"/></w:rPr><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="1" locked="1" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${index + 1}" name="Page ${index + 1} design"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${index + 1}" name="page${index + 1}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${imageRid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p></w:hdr>`;
}

function sectPrXml(headerRid, m, pageW, pageH) {
  return `<w:sectPr><w:headerReference w:type="default" r:id="${headerRid}"/><w:pgSz w:w="${tw(pageW)}" w:h="${tw(pageH)}"${pageW > pageH ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${tw(m.top)}" w:right="${tw(m.right)}" w:bottom="${tw(m.bottom)}" w:left="${tw(m.left)}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`;
}

function canvasBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/** Plain text of a PDF. Blank lines mark paragraph gaps. */
export async function readPdfText(file) {
  const pdfjs = await loadPdfJs();
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  } catch (err) {
    if (err?.name === 'PasswordException') throw new Error('This PDF is password-protected. Remove the password and try again.');
    throw new Error(`This file could not be opened as a PDF (${err?.message || err}).`);
  }
  const pages = [];
  for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n += 1) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    let out = ''; let lastY = null; let lineHeight = 12;
    for (const it of items) {
      if (it.str === undefined) continue;
      const y = it.transform[5];
      if (it.height) lineHeight = it.height;
      if (lastY !== null && Math.abs(y - lastY) > 2) out += Math.abs(y - lastY) > lineHeight * 1.8 ? '\n\n' : '\n';
      out += it.str;
      lastY = y;
    }
    pages.push(out);
  }
  // Words broken across lines ("infor-\nmation") are joined again.
  return pages.join('\n').replace(/([a-z])-\n([a-z])/g, '$1$2');
}

/** Converts a PDF File into a .docx File that keeps the PDF's look. */
export async function convertPdfToDocxFile(file) {
  const pdfjs = await loadPdfJs();
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  } catch (err) {
    if (err?.name === 'PasswordException') throw new Error('This PDF is password-protected. Remove the password and upload it again.');
    throw new Error(`This file could not be opened as a PDF (${err?.message || err}).`);
  }
  if (pdf.numPages > MAX_PAGES) throw new Error(`This PDF has ${pdf.numPages} pages. Templates of up to ${MAX_PAGES} pages are supported.`);
  const dpi = pdf.numPages <= 5 ? 150 : pdf.numPages <= 20 ? 120 : 96;
  const scale = dpi / 72;

  const pages = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const page = await pdf.getPage(n);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;

    const content = await page.getTextContent();
    const items = [];
    for (const it of content.items) {
      if (!it.str || !it.str.trim() && !it.str.includes(' ')) continue;
      const tx = pdfjs.Util.transform(vp1.transform, it.transform);
      const size = Math.round(Math.hypot(tx[2], tx[3]) * 2) / 2;
      if (!size || Math.abs(tx[1]) > 0.05 * Math.abs(tx[0] || 1)) continue; // skip rotated text: stays in artwork
      let fontObj = null;
      try { fontObj = page.commonObjs.get(it.fontName); } catch { fontObj = null; }
      const rawName = fontObj?.name || content.styles?.[it.fontName]?.fontFamily || 'Calibri';
      const style = {
        font: wordFont(rawName),
        size,
        bold: Boolean(fontObj?.bold || fontObj?.black) || /bold|black|heavy|semibold/i.test(rawName),
        italic: Boolean(fontObj?.italic) || /italic|oblique/i.test(rawName),
        color: '000000',
      };
      items.push({ str: it.str, x0: tx[4], x1: tx[4] + it.width, baseline: tx[5], size, style });
    }
    const lines = buildLines(items);
    for (const ln of lines) {
      const color = textColor(ctx, { x0: ln.x0, x1: ln.x1, y0: ln.top, y1: ln.bottom }, scale, canvas.width, canvas.height);
      ln.spans.forEach((s) => { s.style = { ...s.style, color }; });
    }
    const blocks = buildBlocks(lines);

    // Artwork-only copy (all text erased) tells us where the letterhead art is.
    const art = document.createElement('canvas');
    art.width = canvas.width; art.height = canvas.height;
    const actx = art.getContext('2d', { willReadFrequently: true });
    actx.drawImage(canvas, 0, 0);
    eraseBoxes(actx, lines.map((l) => ({ x0: l.x0, x1: l.x1, y0: l.top, y1: l.bottom })), scale, art.width, art.height);
    const artMask = inkMask(art, vp1.width, vp1.height);
    const topArt = maskHasInk(artMask, 0, vp1.height * (HEADER_BAND + 0.05), 0, vp1.width);
    const bottomArt = maskHasInk(artMask, vp1.height * (FOOTER_BAND - 0.05), vp1.height, 0, vp1.width);

    const body = [];
    let chromeCount = 0;
    for (const b of blocks) {
      const size = Math.max(...b.lines.map((l) => l.size));
      const small = size <= 9.5 && b.lines.length <= 3;
      const inTop = b.y1 <= vp1.height * HEADER_BAND;
      const inBottom = b.y0 >= vp1.height * FOOTER_BAND;
      const chrome = (inTop && (topArt || small)) || (inBottom && (bottomArt || small));
      if (hasField(b.text) || !chrome) body.push(b); else chromeCount += 1;
    }

    // Background = the page with only the body text removed (letterhead text stays).
    eraseBoxes(ctx, body.flatMap((b) => b.lines.map((l) => ({ x0: l.x0, x1: l.x1, y0: l.top, y1: l.bottom }))), scale, canvas.width, canvas.height);
    const mask = inkMask(canvas, vp1.width, vp1.height);
    const margins = fitMargins(mask, vp1.width, vp1.height, body);
    margins.mask = mask;

    let image = null;
    if (margins.hasArt || chromeCount) {
      const png = await canvasBlob(canvas, 'image/png');
      const jpg = await canvasBlob(canvas, 'image/jpeg', 0.88);
      image = jpg && png && jpg.size < png.size * 0.7 ? { blob: jpg, ext: 'jpeg' } : { blob: png, ext: 'png' };
    }
    pages.push({ w: vp1.width, h: vp1.height, body, margins, image, allBlocks: blocks });
    page.cleanup();
  }

  // Dominant body style -> document default font.
  const weights = new Map();
  const bodyAll = pages.flatMap((p) => p.body);
  for (const b of bodyAll) for (const l of b.lines) for (const s of l.spans) {
    const k = `${s.style.font}|${s.style.size}`;
    weights.set(k, (weights.get(k) || 0) + s.text.trim().length);
  }
  let baseFont = 'Calibri';
  let baseSize = 11;
  if (bodyAll.length && weights.size) {
    const [k] = [...weights.entries()].sort((a, b) => b[1] - a[1])[0];
    [baseFont] = k.split('|');
    baseSize = parseFloat(k.split('|')[1]) || 11;
  }

  const zip = new JSZip();
  const docRels = [`<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`];
  const overrides = [];
  let bodyXml = '';
  pages.forEach((pg, i) => {
    const headerRid = `rIdHdr${i + 1}`;
    let imageRid = null;
    if (pg.image) {
      imageRid = 'rIdImg1';
      const media = `media/page${i + 1}.${pg.image.ext === 'jpeg' ? 'jpg' : 'png'}`;
      zip.file(`word/${media}`, pg.image.blob);
      zip.file(`word/_rels/header${i + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="${imageRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${media}"/></Relationships>`);
    }
    zip.file(`word/header${i + 1}.xml`, headerXml(i, imageRid, pg.w, pg.h));
    docRels.push(`<Relationship Id="${headerRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header${i + 1}.xml"/>`);
    overrides.push(`<Override PartName="/word/header${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>`);

    const paras = pageBodyXml(pg.body, pg.margins, pg.w, pg.h, bodyAll.length ? baseSize : 11);
    const sect = sectPrXml(headerRid, pg.margins, pg.w, pg.h);
    const isLast = i === pages.length - 1;
    paras.forEach((p, k) => {
      let ppr = p.ppr;
      if (!isLast && k === paras.length - 1) ppr = ppr.replace('</w:pPr>', `${sect}</w:pPr>`);
      bodyXml += `<w:p>${ppr}${p.runs}</w:p>`;
    });
    if (isLast) bodyXml += sect;
  });

  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${overrides.join('')}</Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${docRels.join('')}</Relationships>`);
  const f = xmlEscape(baseFont);
  zip.file('word/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/><w:sz w:val="${Math.round(baseSize * 2)}"/><w:szCs w:val="${Math.round(baseSize * 2)}"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`);
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${bodyXml}</w:body></w:document>`);

  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const name = file.name.replace(/\.pdf$/i, '') + '.docx';
  return new File([blob], name, { type: blob.type });
}
