/**
 * Sheet: a perspective pencil-and-wash renderer for scroll films.
 *
 * Scenes describe real objects in metres (x right, y up, z towards the viewer) and the
 * sheet draws them the way an architect or Leonardo would: slightly bowed pen lines with
 * overshoot, hatching whose density follows the light, a paper wash, and hand-lettered
 * notes. Every primitive takes a reveal value `t` (0..1) so lines draw themselves in as
 * the visitor scrolls, then the tone fills in behind them.
 */

export type V3 = [number, number, number];
export type Pt = [number, number];
export type RGB = [number, number, number];

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const seg = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
export const smooth = (t: number) => t * t * (3 - 2 * t);
export const ease = (t: number) => 1 - Math.pow(1 - clamp(t), 3);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const rad = (d: number) => (d * Math.PI) / 180;
export const bump = (p: number, a: number, b: number, c: number, d: number) => smooth(seg(p, a, b)) * (1 - smooth(seg(p, c, d)));
export const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
export const mix3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
/** Rotate a point about the vertical axis through `o`. */
export const rotY = (p: V3, ang: number, o: V3 = [0, 0, 0]): V3 => {
  const c = Math.cos(ang),
    s = Math.sin(ang),
    x = p[0] - o[0],
    z = p[2] - o[2];
  return [o[0] + x * c + z * s, p[1], o[2] - x * s + z * c];
};

export function parseColor(s: string): RGB {
  s = s.trim();
  if (s.startsWith('#')) {
    const h = s.length === 4 ? s.slice(1).split('').map((c) => c + c).join('') : s.slice(1, 7);
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const m = s.match(/[\d.]+/g);
  return m ? [Number(m[0]), Number(m[1]), Number(m[2])] : [0, 0, 0];
}
export const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const rgba = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${clamp(a)})`;

export interface Palette {
  /** Page background behind the sheet. */
  bg: RGB;
  /** The sheet itself. */
  paper: RGB;
  /** Pen and hatching. */
  ink: RGB;
  /** Highlight colour for notes and live elements (the brand accent). */
  accent: RGB;
  /** A second accent for contrast (signals, warnings). */
  accent2: RGB;
  /** Light-on-dark drawing (chalk on slate) instead of ink on paper. */
  dark: boolean;
}

export interface Look {
  /** Lettering on the drawing: the site's own typeface, upright, sentence case. */
  font: string;
  /** Direction the light comes from (normalised). */
  light: V3;
  /** Pen weight multiplier. */
  weight: number;
}

export interface CameraKey {
  target: V3;
  /** Degrees, 0 looks along -z (from +z towards the origin). */
  yaw: number;
  /** Degrees above the horizon. */
  pitch: number;
  dist: number;
  fov: number;
  /** Shift the picture centre by a fraction of the width / height. */
  ox?: number;
  oy?: number;
  /** Vertical shift on phones, where captions sit at the bottom (default -0.14: picture in the upper half). */
  oyN?: number;
  /** Optional roll in degrees, for a hand-held feel. */
  roll?: number;
}

interface Cam {
  pos: V3;
  r: V3;
  u: V3;
  f: V3;
  focal: number;
  cx: number;
  cy: number;
}

export interface StrokeOpts {
  /** Reveal 0..1: how much of the line is drawn. */
  t?: number;
  alpha?: number;
  width?: number;
  color?: RGB;
  /** Overshoot at the ends, px. */
  over?: number;
  dash?: number[];
  dashOffset?: number;
  seed?: number;
}

export interface FaceOpts {
  /** Base lightness 0 (black) .. 1 (white) before lighting. */
  tone?: number;
  /** Ambient share of the lighting, 0..1. */
  amb?: number;
  alpha?: number;
  /** Draw the outline as pen lines. */
  edges?: boolean;
  /** Reveal for the outline; the fill follows it in. */
  t?: number;
  /** Fill with a flat colour (wash) instead of paper tone. */
  tint?: RGB;
  tintAlpha?: number;
  /** Stipple instead of line hatching (fabric, foliage, earth). */
  stipple?: boolean;
  /** Pen width for edges. */
  width?: number;
  /** Explicit normal (otherwise from the winding). */
  n?: V3;
  /** Draw on top of everything queued so far (labels, live overlays). */
  glow?: number;
}

interface Queued {
  pts: V3[];
  o: FaceOpts;
  z: number;
  seed: number;
}

const NEAR = 0.15;

export class Sheet {
  readonly ctx: CanvasRenderingContext2D;
  private pctx: CanvasRenderingContext2D;
  w = 1;
  h = 1;
  dpr = 1;
  pal: Palette;
  look: Look;
  private cam!: Cam;
  private queue: Queued[] = [];
  private pats: { a: CanvasPattern; b: CanvasPattern; s: CanvasPattern } | null = null;
  private seedN = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private paper: HTMLCanvasElement,
    pal: Palette,
    look: Partial<Look> = {},
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.pctx = paper.getContext('2d')!;
    this.pal = pal;
    this.look = {
      font: look.font ?? 'system-ui, -apple-system, "Segoe UI", sans-serif',
      light: norm(look.light ?? [-0.5, 0.75, 0.45]),
      weight: look.weight ?? 1,
    };
  }

  get narrow() {
    return this.w < 760;
  }

  setPalette(p: Palette) {
    this.pal = p;
    this.pats = null;
    this.paintPaper();
  }

  resize(w: number, h: number, dpr: number) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.dpr = dpr;
    for (const c of [this.canvas, this.paper]) {
      c.width = Math.round(this.w * dpr);
      c.height = Math.round(this.h * dpr);
    }
    this.pats = null;
    this.paintPaper();
  }

  /* ── paper ── */

  private paintPaper() {
    const c = this.pctx,
      pal = this.pal,
      W = this.paper.width,
      H = this.paper.height;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = rgba(pal.bg);
    c.fillRect(0, 0, W, H);
    for (let k = 0; k < 60; k++) {
      const x = hash(k * 3.1) * W,
        y = hash(k * 7.7) * H,
        r = (0.08 + hash(k * 1.3) * 0.25) * Math.max(W, H);
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      const tone = hash(k * 9.2) > 0.5 ? pal.paper : mix(pal.bg, pal.ink, pal.dark ? 0.035 : 0.045);
      g.addColorStop(0, rgba(tone, pal.dark ? 0.22 : 0.3));
      g.addColorStop(1, rgba(tone, 0));
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    }
    // Grain (skipped on very large canvases, where it costs more than it shows)
    if (W * H < 9e6) {
      const img = c.getImageData(0, 0, W, H);
      const d = img.data;
      let s = 1;
      const amp = pal.dark ? 6 : 8;
      for (let i = 0; i < d.length; i += 4) {
        s = (s * 16807) % 2147483647;
        const n = (s / 2147483647 - 0.5) * amp;
        d[i] += n;
        d[i + 1] += n;
        d[i + 2] += n * 0.9;
      }
      c.putImageData(img, 0, 0);
    }
    c.strokeStyle = rgba(pal.ink, pal.dark ? 0.05 : 0.035);
    c.lineWidth = 1;
    for (let k = 0; k < 140; k++) {
      const x = hash(k * 5.3) * W,
        y = hash(k * 2.9) * H,
        l = (6 + hash(k) * 22) * this.dpr,
        a = hash(k * 4.4) * Math.PI;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 3, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
      c.stroke();
    }
    const v = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    v.addColorStop(0, rgba(pal.ink, 0));
    v.addColorStop(1, rgba(pal.dark ? [0, 0, 0] : mix(pal.ink, [120, 80, 40], 0.4), pal.dark ? 0.4 : 0.12));
    c.fillStyle = v;
    c.fillRect(0, 0, W, H);
  }

  private patterns() {
    if (this.pats) return this.pats;
    const d = this.dpr,
      ink = this.pal.ink;
    const tile = (size: number, draw: (c: CanvasRenderingContext2D, S: number) => void) => {
      const cv = document.createElement('canvas');
      const S = Math.max(2, Math.round(size * d));
      cv.width = cv.height = S;
      const c = cv.getContext('2d')!;
      c.strokeStyle = rgba(ink);
      c.fillStyle = rgba(ink);
      c.lineWidth = 0.7 * d;
      draw(c, S);
      return this.ctx.createPattern(cv, 'repeat')!;
    };
    const diag = (dir: 1 | -1) => (c: CanvasRenderingContext2D, S: number) => {
      c.beginPath();
      for (let k = -1; k <= 1; k++) {
        if (dir > 0) {
          c.moveTo(k * S, 0);
          c.lineTo(k * S + S, S);
        } else {
          c.moveTo(k * S, S);
          c.lineTo(k * S + S, 0);
        }
      }
      c.stroke();
    };
    this.pats = {
      a: tile(4.6, diag(1)),
      b: tile(5.4, diag(-1)),
      s: tile(22, (c, S) => {
        for (let k = 0; k < 46; k++) {
          c.globalAlpha = 0.35 + hash(k * 3) * 0.6;
          c.fillRect(hash(k) * S, hash(k * 7.1) * S, 0.9 * d, 0.9 * d);
        }
      }),
    };
    return this.pats;
  }

  /* ── camera ── */

  /** Interpolate between camera keys by scroll progress. Keys are [p, CameraKey]. */
  static camAt(keys: [number, CameraKey][], p: number): CameraKey {
    if (p <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      const [p1, k1] = keys[i];
      if (p <= p1) {
        const [p0, k0] = keys[i - 1];
        const t = smooth(seg(p, p0, p1));
        return {
          target: mix3(k0.target, k1.target, t),
          yaw: lerp(k0.yaw, k1.yaw, t),
          pitch: lerp(k0.pitch, k1.pitch, t),
          dist: Math.exp(lerp(Math.log(k0.dist), Math.log(k1.dist), t)),
          fov: lerp(k0.fov, k1.fov, t),
          ox: lerp(k0.ox ?? 0, k1.ox ?? 0, t),
          oy: lerp(k0.oy ?? 0, k1.oy ?? 0, t),
          oyN: lerp(k0.oyN ?? -0.14, k1.oyN ?? -0.14, t),
          roll: lerp(k0.roll ?? 0, k1.roll ?? 0, t),
        };
      }
    }
    return keys[keys.length - 1][1];
  }

  camera(k: CameraKey) {
    const yaw = rad(k.yaw),
      pitch = rad(clamp(k.pitch, -85, 89.5));
    const pos = add(k.target, mul([Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)], k.dist));
    const f = norm(sub(k.target, pos));
    let r = norm(cross(f, [0, 1, 0]));
    let u = cross(r, f);
    if (k.roll) {
      const a = rad(k.roll),
        c = Math.cos(a),
        s = Math.sin(a);
      const r2 = add(mul(r, c), mul(u, s));
      u = add(mul(u, c), mul(r, -s));
      r = r2;
    }
    // On narrow screens the picture sits centred and a little higher, under the captions.
    const ox = this.narrow ? 0 : (k.ox ?? 0);
    const oy = this.narrow ? (k.oyN ?? -0.14) : (k.oy ?? 0);
    // `fov` spans the picture area: the right ~60% of a desktop screen, the full width on a phone.
    const span = this.narrow ? this.w * 0.95 : Math.min(this.w * 0.6, this.h * 1.1);
    this.cam = { pos, r, u, f, focal: span / 2 / Math.tan(rad(k.fov / 2)), cx: this.w / 2 + ox * this.w, cy: this.h / 2 + oy * this.h };
  }

  get eye(): V3 {
    return this.cam.pos;
  }

  toCam(P: V3): V3 {
    const c = this.cam;
    const v = sub(P, c.pos);
    return [dot(v, c.r), dot(v, c.u), dot(v, c.f)];
  }
  projC(c: V3): Pt {
    const s = this.cam.focal / Math.max(c[2], 0.01);
    return [this.cam.cx + c[0] * s, this.cam.cy - c[1] * s];
  }
  /** Screen position of a world point, or null if it is behind the camera. */
  P(p: V3): Pt | null {
    const c = this.toCam(p);
    return c[2] < NEAR ? null : this.projC(c);
  }
  /** Screen size of `m` metres at the depth of p. */
  scaleAt(p: V3, m = 1) {
    const c = this.toCam(p);
    return (this.cam.focal / Math.max(c[2], 0.01)) * m;
  }

  /* ── frame lifecycle ── */

  begin() {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    this.queue = [];
    this.seedN = 0;
  }

  /* ── strokes ── */

  private clipSeg(a: V3, b: V3): [Pt, Pt] | null {
    let ca = this.toCam(a),
      cb = this.toCam(b);
    if (ca[2] < NEAR && cb[2] < NEAR) return null;
    if (ca[2] < NEAR || cb[2] < NEAR) {
      const t = (NEAR - ca[2]) / (cb[2] - ca[2]);
      const m: V3 = [lerp(ca[0], cb[0], t), lerp(ca[1], cb[1], t), NEAR];
      if (ca[2] < NEAR) ca = m;
      else cb = m;
    }
    return [this.projC(ca), this.projC(cb)];
  }

  /** A pen stroke between two screen points, bowed slightly, with overshoot. */
  pen(a: Pt, b: Pt, seed: number, over = 0) {
    const ctx = this.ctx;
    let [ax, ay] = a,
      [bx, by] = b;
    const dx = bx - ax,
      dy = by - ay,
      len = Math.hypot(dx, dy) || 1;
    if (over) {
      const ux = dx / len,
        uy = dy / len;
      const o1 = over * (0.5 + hash(seed) * 0.9),
        o2 = over * (0.5 + hash(seed + 1) * 0.9);
      ax -= ux * o1;
      ay -= uy * o1;
      bx += ux * o2;
      by += uy * o2;
    }
    const off = (hash(seed + 2) - 0.5) * Math.min(2.2, len * 0.016);
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo((ax + bx) / 2 - (dy / len) * off, (ay + by) / 2 + (dx / len) * off, bx, by);
  }

  private strokeStyle(o: StrokeOpts) {
    const ctx = this.ctx;
    ctx.globalAlpha = clamp(o.alpha ?? 1);
    ctx.strokeStyle = rgba(o.color ?? this.pal.ink);
    ctx.lineWidth = (o.width ?? 1.1) * this.look.weight;
    ctx.setLineDash(o.dash ?? []);
    ctx.lineDashOffset = o.dashOffset ?? 0;
  }

  /** A 3D polyline, revealed from the first point by `t` of its projected length. */
  line(pts: V3[], o: StrokeOpts = {}) {
    const t = o.t ?? 1;
    if (t <= 0.001 || (o.alpha ?? 1) <= 0.005 || pts.length < 2) return;
    const segs: [Pt, Pt][] = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const s = this.clipSeg(pts[i], pts[i + 1]);
      if (!s) continue;
      segs.push(s);
      total += Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]);
    }
    if (!segs.length) return;
    const ctx = this.ctx;
    this.strokeStyle(o);
    ctx.beginPath();
    let left = total * t;
    const seed = o.seed ?? ++this.seedN * 7.31;
    for (let i = 0; i < segs.length && left > 0; i++) {
      const [a, b] = segs[i];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const f = Math.min(1, left / (l || 1));
      left -= l;
      const end: Pt = [lerp(a[0], b[0], f), lerp(a[1], b[1], f)];
      if (segs.length === 1 || pts.length === 2) this.pen(a, end, seed + i, f >= 1 ? (o.over ?? 0) : 0);
      else {
        if (i === 0 || segs[i - 1][1][0] !== a[0] || segs[i - 1][1][1] !== a[1]) ctx.moveTo(a[0], a[1]);
        ctx.lineTo(end[0], end[1]);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  /** Straight 3D segment with the architect's overshoot. */
  seg(a: V3, b: V3, o: StrokeOpts = {}) {
    this.line([a, b], { over: 3, ...o });
  }

  /** Points on a circle/ellipse in the plane spanned by u, v (radii included in u, v). */
  static ring(c: V3, u: V3, v: V3, n = 48, a0 = 0, a1 = Math.PI * 2): V3[] {
    const out: V3[] = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      out.push(add(c, add(mul(u, Math.cos(a)), mul(v, Math.sin(a)))));
    }
    return out;
  }

  /* ── faces ── */

  /** Queue a planar polygon; flush() sorts by depth and draws. */
  face(pts: V3[], o: FaceOpts = {}) {
    if ((o.alpha ?? 1) <= 0.005 || (o.t ?? 1) <= 0.001) return;
    let z = 0;
    for (const p of pts) z += this.toCam(p)[2];
    this.queue.push({ pts, o, z: z / pts.length, seed: ++this.seedN * 3.17 });
  }

  /** A box from min to max corners (axis aligned, optionally rotated about y by `rot` round its centre). */
  box(min: V3, max: V3, o: FaceOpts & { rot?: number; skip?: ('top' | 'bottom' | 'front' | 'back' | 'left' | 'right')[] } = {}) {
    const c: V3 = mix3(min, max, 0.5);
    const r = o.rot ?? 0;
    const P = (x: number, y: number, z: number): V3 => (r ? rotY([x, y, z], r, c) : [x, y, z]);
    const [x0, y0, z0] = min,
      [x1, y1, z1] = max;
    const v = [P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)];
    const faces: Record<string, number[]> = {
      back: [1, 0, 3, 2],
      front: [4, 5, 6, 7],
      left: [0, 4, 7, 3],
      right: [5, 1, 2, 6],
      top: [3, 7, 6, 2],
      bottom: [0, 1, 5, 4],
    };
    for (const [k, idx] of Object.entries(faces)) {
      if (o.skip?.includes(k as 'top')) continue;
      this.face(
        idx.map((i) => v[i]),
        o,
      );
    }
  }

  /** A vertical cylinder (or any axis) as a ring of faces plus caps. */
  cylinder(base: V3, axis: V3, r: number, o: FaceOpts & { n?: never; sides?: number; cap?: boolean } = {}) {
    const a = norm(axis);
    const len = Math.hypot(axis[0], axis[1], axis[2]);
    const helper: V3 = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = mul(norm(cross(a, helper)), r);
    const v = mul(norm(cross(a, u)), r);
    const n = o.sides ?? 16;
    const top = add(base, mul(a, len));
    const ringB = Sheet.ring(base, u, v, n);
    const ringT = Sheet.ring(top, u, v, n);
    for (let i = 0; i < n; i++) this.face([ringB[i], ringB[i + 1], ringT[i + 1], ringT[i]], { ...o, edges: false });
    // Silhouette edges and rims as pen lines
    if (o.edges !== false) {
      this.later(() => {
        this.line(ringT, { t: o.t, alpha: o.alpha, width: o.width });
        this.line(ringB, { t: o.t, alpha: (o.alpha ?? 1) * 0.7, width: o.width });
        const e = this.eye;
        const toEye = norm(sub(e, base));
        const side = norm(cross(a, toEye));
        for (const s of [1, -1]) {
          const off = mul(side, r * s);
          this.seg(add(base, off), add(top, off), { t: o.t, alpha: o.alpha, width: o.width });
        }
      });
    }
    if (o.cap !== false) this.face(ringT.slice(0, n), { ...o, edges: false });
  }

  private post: (() => void)[] = [];
  /** Run after the face queue is flushed (pen work that must sit on top). */
  later(fn: () => void) {
    this.post.push(fn);
  }

  /** Draw every queued face back to front, then the deferred pen work. */
  flush() {
    const q = this.queue.sort((a, b) => b.z - a.z);
    this.queue = [];
    for (const f of q) this.drawFace(f);
    const post = this.post;
    this.post = [];
    for (const fn of post) fn();
  }

  pathOf(pts: V3[]): Pt[] | null {
    const cs = pts.map((p) => this.toCam(p));
    let cl = cs;
    if (!cs.every((c) => c[2] >= NEAR)) {
      cl = [];
      for (let k = 0; k < cs.length; k++) {
        const a = cs[k],
          b = cs[(k + 1) % cs.length];
        const ia = a[2] >= NEAR,
          ib = b[2] >= NEAR;
        if (ia) cl.push(a);
        if (ia !== ib) {
          const t = (NEAR - a[2]) / (b[2] - a[2]);
          cl.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), NEAR]);
        }
      }
    }
    if (cl.length < 3) return null;
    return cl.map((c) => this.projC(c));
  }

  private drawFace(f: Queued) {
    const { pts, o } = f;
    const sp = this.pathOf(pts);
    if (!sp) return;
    const ctx = this.ctx,
      pal = this.pal;
    const t = o.t ?? 1;
    const fillA = (o.alpha ?? 1) * smooth(seg(t, 0.45, 1));
    let n = o.n;
    if (!n) {
      n = norm(cross(sub(pts[1], pts[0]), sub(pts[pts.length - 1], pts[0])));
      // Face the normal towards the viewer for lighting of two-sided faces
      if (dot(n, sub(this.eye, pts[0])) < 0) n = mul(n, -1);
    }
    const build = () => {
      ctx.beginPath();
      sp.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
    };
    if (fillA > 0.01) {
      build();
      const tone = o.tone ?? 0.85;
      const amb = o.amb ?? 0.5;
      const lit = Math.max(0, dot(n, this.look.light));
      const value = clamp(tone * (amb + (1 - amb) * lit));
      this.tone(value, fillA, sp[0], o.stipple, o.tint, o.tintAlpha);
    }
    if (o.edges !== false && t > 0.001) {
      const closed = [...pts, pts[0]];
      this.line(closed, { t, alpha: (o.alpha ?? 1) * 0.9, width: o.width ?? 1, seed: f.seed });
    }
    if (o.glow) {
      build();
      ctx.globalAlpha = o.glow * 0.35;
      ctx.fillStyle = rgba(pal.accent);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  /** Wash and hatching for the current path. `value` 1 = lit paper, 0 = deep shade. */
  tone(value: number, alpha: number, anchor: Pt, stipple?: boolean, tint?: RGB, tintAlpha = 0.5) {
    const ctx = this.ctx,
      pal = this.pal,
      ps = this.patterns();
    const m = new DOMMatrix([1 / this.dpr, 0, 0, 1 / this.dpr, anchor[0], anchor[1]]);
    ps.a.setTransform(m);
    ps.b.setTransform(m);
    ps.s.setTransform(m);
    const d = 1 - value;
    const wash = pal.dark ? mix(pal.paper, pal.ink, value * 0.18) : mix(pal.paper, pal.ink, d * 0.28);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = rgba(wash);
    ctx.fill();
    if (tint) {
      ctx.globalAlpha = alpha * tintAlpha;
      ctx.fillStyle = rgba(tint);
      ctx.fill();
    }
    if (stipple) {
      ctx.globalAlpha = alpha * (pal.dark ? 0.3 : 0.38);
      ctx.fillStyle = ps.s;
      ctx.fill();
    }
    const a1 = pal.dark ? clamp((value - 0.45) * 1.5) * 0.5 : clamp((d - 0.26) * 1.7) * 0.75;
    const a2 = pal.dark ? 0 : clamp((d - 0.56) * 2.2) * 0.65;
    if (a1 > 0.02) {
      ctx.globalAlpha = alpha * a1;
      ctx.fillStyle = ps.a;
      ctx.fill();
    }
    if (a2 > 0.02) {
      ctx.globalAlpha = alpha * a2;
      ctx.fillStyle = ps.b;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** Soft cast shadow on the ground (y = gy) for a footprint polygon. */
  shadow(foot: V3[], alpha: number, gy = 0) {
    if (alpha <= 0.01) return;
    const L = this.look.light;
    const pts = foot.map((p) => {
      const h = p[1] - gy;
      return [p[0] - (L[0] / L[1]) * h, gy + 0.002, p[2] - (L[2] / L[1]) * h] as V3;
    });
    const sp = this.pathOf(pts);
    if (!sp) return;
    const ctx = this.ctx;
    ctx.beginPath();
    sp.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    this.tone(0.35, alpha * 0.5, sp[0]);
  }

  /* ── lettering ── */

  note(text: string, x: number, y: number, alpha = 1, size = 14, align: CanvasTextAlign = 'center', color?: RGB, weight = 500) {
    if (alpha <= 0.01 || !text) return;
    const ctx = this.ctx,
      pal = this.pal;
    ctx.globalAlpha = clamp(alpha);
    ctx.font = `${weight} ${size}px ${this.look.font}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = rgba(pal.paper, 0.85);
    ctx.strokeText(text, x, y);
    ctx.fillStyle = rgba(color ?? pal.ink);
    ctx.fillText(text, x, y);
    ctx.globalAlpha = 1;
  }

  /** Small plain label (figures, captions on screens) without the paper halo. */
  small(text: string, x: number, y: number, alpha = 1, size = 11.5, align: CanvasTextAlign = 'left', color?: RGB, weight = 500) {
    if (alpha <= 0.01 || !text) return;
    const ctx = this.ctx;
    ctx.globalAlpha = clamp(alpha);
    ctx.font = `${weight} ${size}px ${this.look.font}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rgba(color ?? this.pal.ink);
    ctx.fillText(text, x, y);
    ctx.globalAlpha = 1;
  }

  /** A note pinned to a world point with a leader line. */
  callout(P: V3, text: string, dx: number, dy: number, alpha = 1, color?: RGB, size = 13) {
    const a = this.P(P);
    if (!a || alpha <= 0.01) return;
    const ctx = this.ctx;
    // Flip the label to the other side if it would leave the picture (or run under the captions).
    ctx.font = `500 ${size}px ${this.look.font}`;
    const tw = ctx.measureText(text).width + 10;
    const left = this.narrow ? 10 : this.w * 0.42;
    if (dx >= 0 && a[0] + dx + tw > this.w - 12) dx = -Math.abs(dx);
    else if (dx < 0 && a[0] + dx - tw < left) dx = Math.abs(dx);
    const b: Pt = [a[0] + dx, a[1] + dy];
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = rgba(color ?? this.pal.ink, 0.8);
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(a[0], a[1], 2.2, 0, Math.PI * 2);
    ctx.moveTo(a[0], a[1]);
    this.pen(a, b, a[0] * 0.13 + a[1]);
    ctx.stroke();
    ctx.globalAlpha = 1;
    this.note(text, b[0] + (dx >= 0 ? 6 : -6), b[1], alpha, size, dx >= 0 ? 'left' : 'right', color);
  }

  /** Dimension line between two world points, offset by `off`, with ticks and a label. */
  dim(A: V3, B: V3, off: V3, label: string, alpha = 1) {
    if (alpha <= 0.01) return;
    const a = add(A, off),
      b = add(B, off);
    const o = { alpha: alpha * 0.85, width: 0.8 };
    this.seg(A, add(A, mul(off, 1.15)), { ...o, over: 0, alpha: alpha * 0.4 });
    this.seg(B, add(B, mul(off, 1.15)), { ...o, over: 0, alpha: alpha * 0.4 });
    this.seg(a, b, { ...o, over: 0 });
    const pa = this.P(a),
      pb = this.P(b);
    if (!pa || !pb) return;
    const ctx = this.ctx;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = rgba(this.pal.ink);
    ctx.lineWidth = 1;
    for (const p of [pa, pb]) {
      ctx.beginPath();
      ctx.moveTo(p[0] - 4, p[1] + 4);
      ctx.lineTo(p[0] + 4, p[1] - 4);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    this.note(label, (pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2 - 10, alpha, 13);
  }

  /** Screen-space glow dot (live signal, LED). */
  dot(P: V3, r: number, color: RGB, alpha = 1) {
    const a = this.P(P);
    if (!a || alpha <= 0.01) return;
    const ctx = this.ctx;
    const g = ctx.createRadialGradient(a[0], a[1], 0, a[0], a[1], r * 3);
    g.addColorStop(0, rgba(color, alpha));
    g.addColorStop(0.35, rgba(color, alpha * 0.35));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(a[0] - r * 3, a[1] - r * 3, r * 6, r * 6);
  }

  /**
   * Foliage, cloud or rock: an irregular scalloped mass round a world point, stippled and
   * shaded towards the side away from the light. `r` is in metres.
   */
  blob(c: V3, r: number, o: { t?: number; alpha?: number; seed?: number; tone?: number; lobes?: number; flat?: number } = {}) {
    const t = o.t ?? 1,
      alpha = o.alpha ?? 1;
    const a = this.P(c);
    if (!a || t <= 0.001 || alpha <= 0.01) return;
    const R = this.scaleAt(c, r);
    if (R < 1) return;
    const seed = o.seed ?? 1;
    const n = o.lobes ?? 11;
    const flat = o.flat ?? 0.78;
    const pts: Pt[] = [];
    for (let i = 0; i < n * 4; i++) {
      const ang = (i / (n * 4)) * Math.PI * 2;
      const lobe = 0.86 + 0.14 * Math.abs(Math.sin((ang * n) / 2 + seed)) + (hash(seed + i * 0.7) - 0.5) * 0.08;
      pts.push([a[0] + Math.cos(ang) * R * lobe, a[1] + Math.sin(ang) * R * lobe * flat]);
    }
    const ctx = this.ctx;
    const fillA = alpha * smooth(seg(t, 0.4, 1));
    if (fillA > 0.01) {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
      this.tone(o.tone ?? 0.62, fillA, a, true);
      // Shade the side away from the light with a second, offset pass
      ctx.save();
      ctx.clip();
      const L = this.look.light;
      ctx.beginPath();
      ctx.ellipse(a[0] + L[0] * R * 0.55, a[1] - L[1] * R * 0.35, R * 1.05, R * flat * 1.05, 0, 0, Math.PI * 2, true);
      ctx.rect(a[0] - R * 3, a[1] - R * 3, R * 6, R * 6);
      this.tone(0.3, fillA * 0.8, a, true);
      ctx.restore();
    }
    // Scalloped outline, drawn in as t rises
    const m = Math.floor(pts.length * Math.min(1, t * 1.4));
    if (m > 1) {
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = rgba(this.pal.ink);
      ctx.lineWidth = 0.9 * this.look.weight;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < m; i++) {
        const p0 = pts[i - 1],
          p1 = pts[i];
        const mx = (p0[0] + p1[0]) / 2 + (p1[1] - p0[1]) * 0.35,
          my = (p0[1] + p1[1]) / 2 - (p1[0] - p0[0]) * 0.35;
        ctx.quadraticCurveTo(mx, my, p1[0], p1[1]);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  /** Fill a world polygon with a flat translucent colour (coverage areas, light). */
  wash(pts: V3[], color: RGB, alpha: number) {
    if (alpha <= 0.01) return;
    const sp = this.pathOf(pts);
    if (!sp) return;
    const ctx = this.ctx;
    ctx.beginPath();
    sp.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = rgba(color);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

/** Read a palette from CSS custom properties on <html> (falls back to the given defaults). */
export function cssPalette(names: Record<keyof Palette, string>, fallback: Palette): Palette {
  const cs = getComputedStyle(document.documentElement);
  const get = (k: keyof Palette): RGB | boolean => {
    if (k === 'dark') return fallback.dark;
    const v = cs.getPropertyValue(names[k]).trim();
    return v ? parseColor(v) : (fallback[k] as RGB);
  };
  return {
    bg: get('bg') as RGB,
    paper: get('paper') as RGB,
    ink: get('ink') as RGB,
    accent: get('accent') as RGB,
    accent2: get('accent2') as RGB,
    dark: fallback.dark,
  };
}
