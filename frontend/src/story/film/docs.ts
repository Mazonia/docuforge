/**
 * One template, many documents, as a scroll film on a desk: a certificate template with
 * [placeholders], a sheet of names, the columns matched to the fields, the filled pages
 * landing on a stack, one page lifted to check it, and the batch sent out as files and emails.
 * Units are decimetres, so an A4 page is 2.1 × 2.97; the desk is the plane y = 0.
 */
import { Sheet, type CameraKey, type Palette, type RGB, type V3, add, bump, clamp, ease, lerp, mix, mul, rgba, seg, smooth } from './sheet';

export const CHAPTERS = [
  { p: 0.03, t: 'Template' },
  { p: 0.2, t: 'Data' },
  { p: 0.36, t: 'Match' },
  { p: 0.52, t: 'Generate' },
  { p: 0.7, t: 'Check' },
  { p: 0.85, t: 'Send' },
  { p: 0.975, t: 'Open' },
];

const KEYS: [number, CameraKey][] = [
  [0, { target: [-2.45, 0, 0], yaw: 10, pitch: 62, dist: 9.4, fov: 28, ox: 0.16, oyN: 0.24 }],
  [0.12, { target: [-2.45, 0, 0], yaw: 4, pitch: 66, dist: 8.0, fov: 28, ox: 0.16, oyN: 0.2 }],
  [0.2, { target: [2.3, 0, 0], yaw: 4, pitch: 62, dist: 10.6, fov: 28, ox: 0.16 }],
  [0.3, { target: [2.3, 0, 0], yaw: -2, pitch: 64, dist: 10.2, fov: 28, ox: 0.16 }],
  [0.37, { target: [0.4, 0.3, 0], yaw: 0, pitch: 58, dist: 16, fov: 28, ox: 0.16 }],
  [0.46, { target: [0.4, 0.3, 0], yaw: 6, pitch: 56, dist: 16, fov: 28, ox: 0.16 }],
  [0.53, { target: [2.4, 0.4, 0], yaw: 10, pitch: 46, dist: 18.5, fov: 28, ox: 0.16 }],
  [0.63, { target: [3.6, 0.4, 0], yaw: 14, pitch: 42, dist: 17.5, fov: 28, ox: 0.16 }],
  [0.7, { target: [7.05, 1.95, 0.4], yaw: 0, pitch: 22, dist: 8.6, fov: 28, ox: 0.16 }],
  [0.8, { target: [7.05, 1.95, 0.4], yaw: -4, pitch: 20, dist: 8.3, fov: 28, ox: 0.16 }],
  [0.87, { target: [11.0, 0.5, 0], yaw: 4, pitch: 44, dist: 15.5, fov: 28, ox: 0.16 }],
  [0.95, { target: [11.6, 0.5, 0], yaw: 0, pitch: 48, dist: 15.5, fov: 28, ox: 0.16 }],
  [1, { target: [7.6, 0, 0], yaw: 2, pitch: 56, dist: 32, fov: 28, ox: 0.16 }],
];

const PW = 2.1,
  PH = 2.97;
const TPL: V3 = [-3.5, 0.005, -1.48];
const STACK: V3 = [6.0, 0.005, -1.48];
const SHEET: V3 = [0.2, 0.005, -1.25];
const SW = 4.2,
  SH = 2.5;
export const ROWS: [string, string][] = [
  ['Ama Owusu', 'Data analysis'],
  ['Kwame Asare', 'Web design'],
  ['Efua Mensah', 'Project management'],
  ['Yaw Boateng', 'Data analysis'],
  ['Akosua Darko', 'Bookkeeping'],
  ['Kojo Annan', 'Web design'],
];
const DATE = '12 December 2026';

export interface DocsCopy {
  org: string;
  title: string;
  labels: { template: string; fields: string; sheet: string; match: string; stack: string; layout: string; pdf: string; word: string; email: string };
}

export class DocsFilm {
  sheet: Sheet;
  constructor(
    canvas: HTMLCanvasElement,
    paper: HTMLCanvasElement,
    pal: Palette,
    font: string,
    private copy: DocsCopy,
  ) {
    this.sheet = new Sheet(canvas, paper, pal, { font, light: [-0.4, 0.85, 0.35] });
  }

  resize(w: number, h: number, dpr: number) {
    this.sheet.resize(w, h, dpr);
  }

  draw(p: number) {
    const s = this.sheet;
    s.begin();
    s.camera(Sheet.camAt(KEYS, p));
    this.desk();
    this.template(p);
    this.data(p);
    this.match(p);
    this.generate(p);
    this.check(p);
    this.send(p);
    this.labels(p);
  }

  /* ── helpers ── */

  /**
   * Draws a 2D picture (w × h canvas units) onto a world-space rectangle with correct
   * perspective. The picture is rendered once to an offscreen canvas, cached by key, then
   * laid down as a grid of small cells, each mapped with its own affine transform.
   */
  private cache = new Map<string, HTMLCanvasElement>();
  private onQuad(o: V3, ux: V3, uy: V3, w: number, h: number, alpha: number, fn: (ctx: CanvasRenderingContext2D) => void, key?: string) {
    const s = this.sheet;
    if (alpha <= 0.01) return;
    const N = 8;
    const grid: ([number, number] | null)[][] = [];
    for (let j = 0; j <= N; j++) {
      const row: ([number, number] | null)[] = [];
      for (let i = 0; i <= N; i++) row.push(s.P(add(o, add(mul(ux, i / N), mul(uy, j / N)))));
      grid.push(row);
    }
    const k = (key ?? '') + (s.pal.dark ? ':d' : ':l');
    let tex = key ? this.cache.get(k) : undefined;
    if (!tex) {
      tex = document.createElement('canvas');
      tex.width = w * 2;
      tex.height = h * 2;
      const c = tex.getContext('2d')!;
      c.scale(2, 2);
      fn(c);
      if (key) {
        if (this.cache.size > 80) this.cache.clear();
        this.cache.set(k, tex);
      }
    }
    const ctx = s.ctx;
    const d = s.dpr;
    const cw = tex.width / N,
      ch = tex.height / N;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const a = grid[j][i],
          b = grid[j][i + 1],
          c = grid[j + 1][i],
          e = grid[j + 1][i + 1];
        if (!a || !b || !c || !e) continue;
        // Clip to the true cell, grown a hair so neighbours meet without seams.
        const mx = (a[0] + b[0] + c[0] + e[0]) / 4,
          my = (a[1] + b[1] + c[1] + e[1]) / 4;
        const g = (p: [number, number]): [number, number] => [p[0] + Math.sign(p[0] - mx) * 0.6, p[1] + Math.sign(p[1] - my) * 0.6];
        ctx.setTransform(d, 0, 0, d, 0, 0);
        ctx.save();
        ctx.beginPath();
        [a, b, e, c].map(g).forEach((p, n) => (n ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.closePath();
        ctx.clip();
        ctx.setTransform((d * (b[0] - a[0])) / cw, (d * (b[1] - a[1])) / cw, (d * (c[0] - a[0])) / ch, (d * (c[1] - a[1])) / ch, d * a[0], d * a[1]);
        ctx.drawImage(tex, i * cw, j * ch, cw + 1, ch + 1, 0, 0, cw + 1, ch + 1);
        ctx.restore();
      }
    ctx.restore();
    ctx.setTransform(d, 0, 0, d, 0, 0);
  }

  private txt(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, weight = 500, color?: RGB, align: CanvasTextAlign = 'left') {
    ctx.font = `${weight} ${size}px ${this.sheet.look.font}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rgba(color ?? this.sheet.pal.ink);
    ctx.fillText(t, x, y);
  }

  private paperFill(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const pal = this.sheet.pal;
    ctx.fillStyle = rgba(pal.dark ? mix(pal.paper, pal.ink, 0.1) : [255, 255, 255]);
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = rgba(pal.ink, 0.6);
    ctx.lineWidth = 1.4;
    ctx.strokeRect(0.7, 0.7, w - 1.4, h - 1.4);
  }

  /** A soft shadow under a flat sheet lying at height y over the desk. */
  private sheetShadow(o: V3, ux: V3, uy: V3, alpha: number) {
    const s = this.sheet;
    const lift = Math.max(0.02, o[1]);
    const off: V3 = [0.06 + lift * 0.3, -o[1] + 0.002, 0.08 + lift * 0.3];
    const q = add(o, off);
    s.wash([q, add(q, ux), add(add(q, ux), uy), add(q, uy)].map((P) => [P[0], 0.002, P[2]] as V3), s.pal.dark ? [0, 0, 0] : s.pal.ink, (s.pal.dark ? 0.35 : 0.08) * alpha / (1 + lift));
  }

  /**
   * The certificate. With `row` it is a filled copy; without, the template with its
   * [placeholders] highlighted. `filled` (0..1) cross-fades placeholders to values.
   */
  private certificate(ctx: CanvasRenderingContext2D, row: [string, string] | null, filled = row ? 1 : 0) {
    const pal = this.sheet.pal;
    const W = 420,
      H = 594;
    this.paperFill(ctx, W, H);
    // Letterhead
    ctx.fillStyle = rgba(pal.accent);
    ctx.fillRect(0, 0, W, 10);
    ctx.strokeStyle = rgba(pal.accent);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(52, 58, 20, 0, Math.PI * 2);
    ctx.stroke();
    this.txt(ctx, this.copy.org, 84, 58, 15, 700);
    this.txt(ctx, this.copy.title, W / 2, 150, 25, 800, undefined, 'center');
    this.txt(ctx, 'This is to certify that', W / 2, 200, 14, 500, mix(pal.ink, pal.paper, 0.35), 'center');
    const field = (ph: string, val: string, y: number, size: number) => {
      const muted = mix(pal.ink, pal.paper, 0.35);
      if (filled < 1) {
        ctx.font = `600 ${size}px ${this.sheet.look.font}`;
        const tw = ctx.measureText(ph).width + 16;
        ctx.globalAlpha = 1 - filled;
        ctx.fillStyle = rgba(pal.accent, 0.18);
        ctx.fillRect(W / 2 - tw / 2, y - size * 0.8, tw, size * 1.6);
        this.txt(ctx, ph, W / 2, y, size, 600, pal.dark ? mix(pal.accent, pal.ink, 0.3) : mix(pal.accent, pal.ink, 0.45), 'center');
        ctx.globalAlpha = 1;
      }
      if (filled > 0) {
        ctx.globalAlpha = filled;
        this.txt(ctx, val, W / 2, y, size, 700, undefined, 'center');
        ctx.globalAlpha = 1;
      }
      void muted;
    };
    field('[Full name]', row?.[0] ?? '', 244, 26);
    this.txt(ctx, 'has completed the course', W / 2, 292, 14, 500, mix(pal.ink, pal.paper, 0.35), 'center');
    field('[Course]', row?.[1] ?? '', 330, 20);
    field('[Date]', DATE, 380, 15);
    // Signature line
    ctx.strokeStyle = rgba(pal.ink, 0.6);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(60, 500);
    ctx.lineTo(190, 500);
    ctx.moveTo(230, 500);
    ctx.lineTo(360, 500);
    ctx.stroke();
    this.txt(ctx, 'Director', 125, 520, 12, 500, mix(pal.ink, pal.paper, 0.4), 'center');
    this.txt(ctx, 'Registrar', 295, 520, 12, 500, mix(pal.ink, pal.paper, 0.4), 'center');
    // A scribbled signature on filled copies
    if (filled > 0.5) {
      ctx.strokeStyle = rgba(pal.ink, 0.7);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(80, 492);
      ctx.bezierCurveTo(100, 460, 110, 505, 130, 480);
      ctx.bezierCurveTo(145, 465, 150, 500, 175, 485);
      ctx.stroke();
    }
  }

  /* ── scenes ── */

  private desk() {
    const s = this.sheet;
    for (let x = -8; x <= 16; x += 1) s.seg([x, 0, -5], [x, 0, 5], { alpha: 0.1, width: 0.6, over: 0 });
    for (let z = -5; z <= 5; z += 1) s.seg([-8, 0, z], [16, 0, z], { alpha: 0.1, width: 0.6, over: 0 });
  }

  private template(p: number) {
    const ux: V3 = [PW, 0, 0],
      uy: V3 = [0, 0, PH];
    const away = 1 - 0.85 * bump(p, 0.66, 0.7, 0.83, 0.86);
    this.sheetShadow(TPL, ux, uy, away);
    this.onQuad(TPL, ux, uy, 420, 594, away, (ctx) => this.certificate(ctx, null, 0), 'tpl');
    this.sheet.line([TPL, add(TPL, ux), add(add(TPL, ux), uy), add(TPL, uy), TPL], { alpha: 0.8 * away, width: 1 });
  }

  private data(p: number) {
    const s = this.sheet;
    const a = smooth(seg(p, 0.14, 0.2)) * (1 - 0.85 * bump(p, 0.66, 0.7, 0.83, 0.86));
    if (a <= 0.01) return;
    const k = Math.round(seg(p, 0.18, 0.3) * 56) / 56;
    const ux: V3 = [SW, 0, 0],
      uy: V3 = [0, 0, SH];
    this.sheetShadow(SHEET, ux, uy, a);
    const pal = s.pal;
    this.onQuad(SHEET, ux, uy, 840, 500, a, (ctx) => {
      this.paperFill(ctx, 840, 500);
      const cols = [24, 300, 620];
      ctx.fillStyle = rgba(pal.accent2, 0.14);
      ctx.fillRect(2, 2, 836, 64);
      ['Full name', 'Course', 'Date'].forEach((h, i) => this.txt(ctx, h, cols[i], 34, 24, 800));
      ROWS.forEach(([n, c], i) => {
        const r = clamp(k * 7 - i);
        if (r <= 0) return;
        ctx.globalAlpha = r;
        const y = 104 + i * 64;
        this.txt(ctx, n, cols[0], y, 23, 500);
        this.txt(ctx, c, cols[1], y, 23, 500);
        this.txt(ctx, DATE, cols[2], y, 20, 500, mix(pal.ink, pal.paper, 0.25));
        ctx.fillStyle = rgba(pal.ink, 0.1);
        ctx.fillRect(10, y + 31, 820, 1.5);
        ctx.globalAlpha = 1;
      });
      ctx.strokeStyle = rgba(pal.ink, 0.12);
      ctx.lineWidth = 1.5;
      for (const x of [284, 604]) {
        ctx.beginPath();
        ctx.moveTo(x, 2);
        ctx.lineTo(x, 498);
        ctx.stroke();
      }
    }, `sheet:${k}`);
    s.line([SHEET, add(SHEET, ux), add(add(SHEET, ux), uy), add(SHEET, uy), SHEET], { alpha: 0.8 * a, width: 1 });
  }

  /** Column headers linked to the placeholders they fill. */
  private match(p: number) {
    const s = this.sheet;
    const a = bump(p, 0.35, 0.38, 0.5, 0.53);
    if (a <= 0.01) return;
    const k = ease(seg(p, 0.36, 0.44));
    const hdrZ = SHEET[2] + (34 / 500) * SH;
    const from: V3[] = [
      [SHEET[0] + (90 / 840) * SW, 0.01, hdrZ],
      [SHEET[0] + (360 / 840) * SW, 0.01, hdrZ],
      [SHEET[0] + (670 / 840) * SW, 0.01, hdrZ],
    ];
    const to: V3[] = [244, 330, 380].map((y) => [TPL[0] + PW / 2, 0.01, TPL[2] + (y / 594) * PH] as V3);
    from.forEach((A, i) => {
      const B = to[i];
      const pts: V3[] = [];
      for (let j = 0; j <= 30; j++) {
        const u = j / 30;
        pts.push([lerp(A[0], B[0], u), Math.sin(u * Math.PI) * (0.9 + i * 0.25), lerp(A[2], B[2], u)]);
      }
      s.line(pts, { t: clamp(k * 1.4 - i * 0.2), color: s.pal.accent, alpha: a, width: 1.4, dash: [6, 5] });
      if (k > 0.9) {
        s.dot(B, 4, s.pal.accent, a);
        s.dot(A, 4, s.pal.accent, a);
      }
    });
  }

  /** Filled pages leave the template and land on the stack, one per row. */
  private pagePose(i: number, t: number): { o: V3; ux: V3; uy: V3 } {
    const e = ease(t);
    const start = TPL,
      end: V3 = [STACK[0] + Math.sin(i * 1.7) * 0.06, STACK[1] + i * 0.012, STACK[2] + Math.cos(i * 1.3) * 0.05];
    const o: V3 = [lerp(start[0], end[0], e), lerp(start[1], end[1], e) + Math.sin(e * Math.PI) * 2.2, lerp(start[2], end[2], e)];
    const rot = Math.sin(e * Math.PI) * 0.25 + (i - 2.5) * 0.012 * e;
    const ux: V3 = [Math.cos(rot) * PW, 0, Math.sin(rot) * PW];
    const uy: V3 = [-Math.sin(rot) * PH, 0, Math.cos(rot) * PH];
    return { o, ux, uy };
  }

  private generate(p: number) {
    const k = seg(p, 0.52, 0.66);
    const n = ROWS.length;
    const lifted = smooth(seg(p, 0.68, 0.72)) * (1 - smooth(seg(p, 0.82, 0.85)));
    for (let i = 0; i < n; i++) {
      const t = clamp(k * (n + 1.5) - i * 1.1);
      if (t <= 0) continue;
      if (i === n - 1 && lifted > 0.01) continue;
      const { o, ux, uy } = this.pagePose(i, t);
      const f = Math.round(smooth(seg(t, 0.3, 0.7)) * 10) / 10;
      this.sheetShadow(o, ux, uy, 1);
      this.onQuad(o, ux, uy, 420, 594, 1, (ctx) => this.certificate(ctx, ROWS[i], f), `c${i}:${f}`);
      this.sheet.line([o, add(o, ux), add(add(o, ux), uy), add(o, uy), o], { alpha: 0.8, width: 1 });
    }
  }

  /** The top page stands up to be read, then lies back down. */
  private check(p: number) {
    const lifted = smooth(seg(p, 0.68, 0.72)) * (1 - smooth(seg(p, 0.82, 0.85)));
    if (lifted <= 0.01 || p < 0.6) return;
    const base = this.pagePose(ROWS.length - 1, 1);
    const ang = lifted * 1.25;
    const centre: V3 = add(base.o, [PW / 2, lifted * 1.7, PH / 2]);
    const ux: V3 = [PW, 0, 0];
    const uy: V3 = mul([0, -Math.sin(ang), Math.cos(ang)], PH);
    const o = add(centre, add(mul(ux, -0.5), mul(uy, -0.5)));
    this.sheetShadow(o, ux, uy, 1);
    this.onQuad(o, ux, uy, 420, 594, 1, (ctx) => this.certificate(ctx, ROWS[ROWS.length - 1], 1), `c${ROWS.length - 1}:1`);
    this.sheet.line([o, add(o, ux), add(add(o, ux), uy), add(o, uy), o], { alpha: 0.85, width: 1 });
    // Margin guides: the layout is kept exactly
    const g = bump(p, 0.72, 0.745, 0.8, 0.82);
    if (g > 0.01) {
      const m = 0.17;
      const c1 = add(o, add(mul(ux, m / PW), mul(uy, m / PH)));
      const c2 = add(o, add(mul(ux, 1 - m / PW), mul(uy, m / PH)));
      const c3 = add(o, add(mul(ux, 1 - m / PW), mul(uy, 1 - m / PH)));
      const c4 = add(o, add(mul(ux, m / PW), mul(uy, 1 - m / PH)));
      this.sheet.line([c1, c2, c3, c4, c1], { color: this.sheet.pal.accent, alpha: g, width: 1.1, dash: [5, 4] });
    }
  }

  /** The batch leaves as files and emails. */
  private send(p: number) {
    const s = this.sheet;
    const k = seg(p, 0.85, 0.95);
    if (k <= 0) return;
    const pal = s.pal;
    const items: { kind: 'pdf' | 'docx' | 'mail'; lane: number }[] = [
      { kind: 'pdf', lane: -1.2 },
      { kind: 'docx', lane: 0 },
      { kind: 'mail', lane: 1.2 },
    ];
    items.forEach((it, j) => {
      for (let c = 0; c < 3; c++) {
        const t = clamp(k * 3 - c * 0.5 - j * 0.15);
        if (t <= 0) continue;
        const e = ease(t);
        const from: V3 = [STACK[0] + PW, 0.3, STACK[2] + PH / 2];
        const to: V3 = [11.5 + c * 1.2, 0.02, it.lane - 0.5];
        const o: V3 = [lerp(from[0], to[0], e), lerp(from[1], to[1], e) + Math.sin(e * Math.PI) * 1.3, lerp(from[2], to[2], e)];
        const w = it.kind === 'mail' ? 1.0 : 0.75,
          h = it.kind === 'mail' ? 0.62 : 0.95;
        const ux: V3 = [w, 0, 0],
          uy: V3 = [0, 0, h];
        this.sheetShadow(o, ux, uy, 1);
        this.onQuad(o, ux, uy, 100, (100 * h) / w, 1, (ctx) => {
          const H = (100 * h) / w;
          this.paperFill(ctx, 100, H);
          if (it.kind === 'mail') {
            ctx.strokeStyle = rgba(pal.ink, 0.6);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(3, 4);
            ctx.lineTo(50, H * 0.55);
            ctx.lineTo(97, 4);
            ctx.stroke();
          } else {
            ctx.fillStyle = rgba(it.kind === 'pdf' ? pal.accent2 : pal.accent);
            ctx.fillRect(10, H - 44, 80, 30);
            this.txt(ctx, it.kind === 'pdf' ? 'PDF' : 'Word', 50, H - 29, 17, 800, pal.dark ? pal.bg : [255, 255, 255], 'center');
            ctx.fillStyle = rgba(pal.ink, 0.3);
            for (let r = 0; r < 4; r++) ctx.fillRect(12, 16 + r * 14, 60 - r * 8, 5);
          }
        }, it.kind);
        s.line([o, add(o, ux), add(add(o, ux), uy), add(o, uy), o], { alpha: 0.8, width: 0.9 });
      }
    });
  }

  private labels(p: number) {
    const s = this.sheet;
    const L = this.copy.labels;
    if (!s.narrow) s.callout([TPL[0] + PW, 0.01, TPL[2] + 0.4], L.template, 60, -40, bump(p, 0.04, 0.07, 0.13, 0.16));
    if (!s.narrow) s.callout([TPL[0] + PW * 0.72, 0.01, TPL[2] + (244 / 594) * PH], L.fields, 70, 30, bump(p, 0.07, 0.1, 0.13, 0.16), s.pal.accent);
    s.callout([SHEET[0] + SW * 0.55, 0.01, SHEET[2] + SH], L.sheet, 40, 40, bump(p, 0.22, 0.25, 0.3, 0.33));
    s.callout([-0.6, 1.6, 0], L.match, 40, -50, bump(p, 0.42, 0.45, 0.49, 0.52), s.pal.accent);
    s.callout([STACK[0] + PW, 0.1, STACK[2]], L.stack, 50, -50, bump(p, 0.6, 0.63, 0.66, 0.68));
    const lift = this.pagePose(ROWS.length - 1, 1);
    if (!s.narrow) s.callout(add(lift.o, [PW, 2.3, 0.6]), L.layout, 60, -30, bump(p, 0.74, 0.76, 0.8, 0.82), s.pal.accent);
    s.callout([11.9, 0.02, -1.7], L.pdf, -30, -40, bump(p, 0.9, 0.92, 0.96, 0.98));
    s.callout([14.9, 0.02, -0.2], L.word, 40, -30, bump(p, 0.9, 0.92, 0.96, 0.98));
    s.callout([14.9, 0.02, 1.0], L.email, 40, 30, bump(p, 0.9, 0.92, 0.96, 0.98), s.pal.accent);
  }
}
