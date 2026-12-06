/**
 * Overlay field helpers — movable, absolutely-positioned blocks that DocuForge
 * places on the printed page (references, serials, dates, address blocks, a body
 * box or any custom note). Positions are kept as percentages of the page so they
 * are resolution-independent and map straight onto the layout canvas and onto the
 * generated .docx frame (see applyOverlayFields in docxEngine.js /
 * apply_overlay_fields in processor.py).
 */

// kind -> default field shape. x/y are the top-left of the box, as % of the page.
export const FIELD_KINDS = {
  reference: {
    icon: 'Hash',
    name: 'Reference',
    blurb: 'Our Ref / Your Ref line',
    defaults: { label: 'Our Ref:', text: '[Our Ref]', align: 'right', xPct: 60, yPct: 17, wPct: 34, fontSize: null },
  },
  serial: {
    icon: 'Barcode',
    name: 'Serial No.',
    blurb: 'Document / serial number',
    defaults: { label: 'Serial No.', text: '[Serial No]', align: 'left', xPct: 8, yPct: 17, wPct: 34, fontSize: null },
  },
  date: {
    icon: 'CalendarDays',
    name: 'Date',
    blurb: 'Dateline',
    defaults: { label: '', text: '[Date]', align: 'right', xPct: 62, yPct: 11, wPct: 30, fontSize: null },
  },
  address: {
    icon: 'MapPin',
    name: 'Address block',
    blurb: 'Recipient name & address',
    defaults: { label: '', text: '[Recipient Name]\n[Address Line 1]\n[Address Line 2]', align: 'left', xPct: 8, yPct: 26, wPct: 46, fontSize: null },
  },
  body: {
    icon: 'AlignLeft',
    name: 'Body box',
    blurb: 'A positioned block of body text',
    defaults: { label: '', text: 'Type the body of your letter here…', align: 'left', xPct: 8, yPct: 42, wPct: 84, fontSize: null },
  },
  custom: {
    icon: 'Type',
    name: 'Custom field',
    blurb: 'Any text, anywhere',
    defaults: { label: '', text: 'New field', align: 'left', xPct: 20, yPct: 20, wPct: 32, fontSize: null },
  },
};

export const FIELD_KIND_ORDER = ['reference', 'serial', 'date', 'address', 'body', 'custom'];

let seq = 0;
function newId(kind) {
  seq += 1;
  return `fld_${kind}_${Date.now().toString(36)}_${seq}`;
}

export function makeField(kind, overrides = {}) {
  const spec = FIELD_KINDS[kind] || FIELD_KINDS.custom;
  return {
    id: newId(kind),
    kind,
    ...spec.defaults,
    ...overrides,
  };
}

// Only the properties the engines need (drops nothing here, but keeps the shape
// explicit and future-proof against UI-only keys).
export function serializeFields(fields) {
  return (fields || []).map((f) => ({
    id: f.id,
    kind: f.kind,
    label: f.label || '',
    text: f.text || '',
    align: f.align || 'left',
    xPct: f.xPct,
    yPct: f.yPct,
    wPct: f.wPct,
    fontSize: f.fontSize || null,
  }));
}

const KEY_HINTS = [
  { kind: 'reference', words: ['our ref', 'your ref', 'reference', 'ref no', 'ref.'] },
  { kind: 'serial', words: ['serial', 'serial no', 'document no', 'doc no', 'file no'] },
  { kind: 'date', words: ['date'] },
];

/**
 * Proposes a sensible starter layout for a freshly loaded template:
 *  - reuses any [placeholders] that look like a reference / serial / date so they
 *    stay fillable from the form / batch grid,
 *  - otherwise drops a Date and an Our Ref line near the top of the page.
 * The user can drag, edit, add or remove everything afterwards.
 */
export function suggestLayout(template) {
  const placeholders = template?.placeholders || [];
  const fields = [];
  const usedKinds = new Set();

  for (const p of placeholders) {
    if (p.is_clause) continue;
    const key = String(p.key || p.label || '').toLowerCase();
    for (const hint of KEY_HINTS) {
      if (usedKinds.has(hint.kind)) continue;
      if (hint.words.some((w) => key.includes(w))) {
        fields.push(makeField(hint.kind, { text: p.raw, label: hint.kind === 'date' ? '' : FIELD_KINDS[hint.kind].defaults.label }));
        usedKinds.add(hint.kind);
      }
    }
  }

  if (!usedKinds.has('date')) fields.push(makeField('date'));
  if (!usedKinds.has('reference')) fields.push(makeField('reference'));

  // Stack whatever we auto-added on the right so it never collides.
  let y = 11;
  for (const f of fields) {
    if (f.align === 'right' && f.kind !== 'serial') {
      f.yPct = y;
      y += 7;
    }
  }
  return fields;
}

/** Fills [tokens] in overlay text from the active replacements for preview only. */
export function resolveFieldText(text, replacements = {}) {
  return String(text || '').replace(/\[[^[\]\n\r]+\]/g, (token) => {
    const v = replacements[token];
    return v != null && String(v).trim() ? String(v) : token;
  });
}
