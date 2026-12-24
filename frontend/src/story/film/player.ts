/**
 * Scroll-film player: turns the scroll position over a tall section into a film
 * progress p (0..1) and keeps everything on screen in step with it.
 *
 * Markup conventions inside `root`:
 *   data-fx="a,b,c,d"      fade/slide in over [a,b], out over [c,d] (a = -1: visible from the start,
 *                          c > 1: never leaves). Captions with these also slow autoplay down while
 *                          fully visible, unless they carry data-nohold.
 *   data-count="a,b,to,dec" count up to `to` over [a,b] (data-pre / data-suf for affixes)
 *   data-bar               progress bar (scaleX = p)
 *   data-head              playhead dot (left = p)
 *   data-chap              chapter label; gets --on (0..1) so the highlight glides between chapters
 *   data-seek="p"          click to jump to p
 *   data-play              play/pause button (aria-pressed is kept in sync; put the two labels in
 *                          .fk-on / .fk-off spans)
 */
import { clamp, seg, smooth } from './sheet';

export interface FilmHooks {
  resize(w: number, h: number, dpr: number): void;
  draw(p: number): void;
}

export interface MountOptions {
  root: HTMLElement;
  stage: HTMLElement;
  hooks: FilmHooks;
  /** Film progress of each chapter label, in order. */
  chapters: number[];
  /** Seconds to autoplay the film at the base pace. */
  seconds?: number;
  /** Called on every painted frame (for React-free extras). */
  onFrame?: (p: number) => void;
}

const NAV_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Escape']);
let styled = false;

export function mountFilm(o: MountOptions): () => void {
  const { root, stage, hooks } = o;
  if (!styled) {
    styled = true;
    const st = document.createElement('style');
    st.textContent = '[data-play][aria-pressed="true"] .fk-off,[data-play]:not([aria-pressed="true"]) .fk-on{display:none}';
    document.head.appendChild(st);
  }

  const fxEls = [...root.querySelectorAll<HTMLElement>('[data-fx]')].map((el) => ({ el, k: el.dataset.fx!.split(',').map(Number), last: -1 }));
  const counters = [...root.querySelectorAll<HTMLElement>('[data-count]')].map((el) => {
    const [a, b, to, dec] = el.dataset.count!.split(',').map(Number);
    return { el, a, b, to, pre: el.dataset.pre ?? '', suf: el.dataset.suf ?? '', fmt: new Intl.NumberFormat('en-GB', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 }) };
  });
  const bars = [...root.querySelectorAll<HTMLElement>('[data-bar]')];
  const heads = [...root.querySelectorAll<HTMLElement>('[data-head]')];
  const chips = [...root.querySelectorAll<HTMLElement>('[data-chap]')];
  const plays = [...root.querySelectorAll<HTMLElement>('[data-play]')];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const holds = fxEls.filter((e) => !('nohold' in e.el.dataset) && e.k[2] <= 1).map((e) => [Math.max(0, e.k[1]), e.k[2]] as [number, number]);

  let target = 0,
    shown = -1,
    raf = 0,
    last = 0,
    top = 0,
    dpr = Math.min(2, window.devicePixelRatio || 1),
    cost = 0,
    frames = 0;

  const span = () => Math.max(1, root.offsetHeight - stage.clientHeight);
  const startY = () => root.getBoundingClientRect().top + window.scrollY - top;
  const read = () => {
    const r = root.getBoundingClientRect();
    target = clamp((top - r.top) / span());
  };

  const paint = (p: number) => {
    const t0 = performance.now();
    hooks.draw(p);
    const dt = performance.now() - t0;
    cost = frames ? cost * 0.85 + dt * 0.15 : dt;
    // Slow device: step the canvas resolution down towards 1x so scrolling stays smooth.
    if (++frames > 12 && cost > 11 && dpr > 1) {
      dpr = Math.max(1, dpr - 0.25);
      hooks.resize(stage.clientWidth, stage.clientHeight, dpr);
      hooks.draw(p);
      frames = 0;
    }
    for (const e of fxEls) {
      const [a, b, c, d] = e.k;
      const i = a < 0 ? 1 : smooth(seg(p, a, b));
      const out = c > 1 ? 0 : smooth(seg(p, c, d));
      const op = Math.round(i * (1 - out) * 1000) / 1000;
      if (op === e.last) continue;
      e.last = op;
      e.el.style.opacity = String(op);
      e.el.style.transform = `translate3d(0,${((1 - i) * 22 - out * 22).toFixed(1)}px,0)`;
      e.el.style.visibility = op < 0.01 ? 'hidden' : 'visible';
      e.el.style.pointerEvents = op > 0.6 ? '' : 'none';
    }
    for (const c of counters) {
      const s = c.pre + c.fmt.format(c.to * smooth(seg(p, c.a, c.b))) + c.suf;
      if (c.el.textContent !== s) c.el.textContent = s;
    }
    for (const b of bars) b.style.transform = `scaleX(${p.toFixed(4)})`;
    for (const h of heads) h.style.left = `${(p * 100).toFixed(3)}%`;
    if (chips.length) {
      const C = o.chapters;
      let f = 0;
      for (let i = 0; i < C.length - 1; i++) if (p >= C[i]) f = i + clamp((p - C[i]) / (C[i + 1] - C[i]));
      chips.forEach((el, i) => el.style.setProperty('--on', Math.max(0, 1 - Math.abs(f - i)).toFixed(3)));
    }
    o.onFrame?.(p);
  };

  const tick = (now: number) => {
    raf = 0;
    const dt = last ? Math.min(64, now - last) : 16;
    last = now;
    const k = reduce ? 1 : 1 - Math.exp(-dt / 120);
    shown = shown < 0 ? target : shown + (target - shown) * k;
    if (Math.abs(target - shown) < 0.0002) shown = target;
    paint(shown);
    if (shown !== target) raf = requestAnimationFrame(tick);
    else last = 0;
  };
  const kick = () => {
    if (!raf) raf = requestAnimationFrame(tick);
  };
  const size = () => {
    top = parseFloat(getComputedStyle(stage).top) || 0;
    hooks.resize(stage.clientWidth, stage.clientHeight, dpr);
    frames = 0;
    shown = -1;
    for (const e of fxEls) e.last = -1;
    read();
    kick();
  };
  const ro = new ResizeObserver(size);
  ro.observe(stage);
  size();
  const onScroll = () => {
    read();
    kick();
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  document.fonts?.ready.then(() => shown >= 0 && paint(shown));

  /* ── autoplay: scrolls the page itself, hands control back on any opposing input ── */
  let playing = false,
    ar = 0,
    y = 0,
    seen = 0,
    alast = 0,
    began = 0;
  const end = () => Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  const isControl = (t: EventTarget | null) => t instanceof Element && !!t.closest('[data-play]');
  const setPlaying = (v: boolean) => {
    playing = v;
    for (const b of plays) {
      b.setAttribute('aria-pressed', String(v));
      const l = b.dataset.label;
      if (l) b.setAttribute('aria-label', v ? `Pause ${l}` : `Play ${l}`);
    }
  };
  const step = (now: number) => {
    ar = 0;
    if (!playing) return;
    const dt = alast ? Math.min(64, now - alast) : 16;
    alast = now;
    const actual = window.scrollY;
    if (actual < seen - 2) return stop();
    if (actual > seen + 2) y = actual;
    const s0 = startY(),
      sp = span();
    const p = (y - s0) / sp;
    const inFilm = p >= 0 && p <= 1;
    const hold = inFilm && holds.some(([a, b]) => p >= a && p <= b);
    const pace = !inFilm ? 2.2 : hold ? 0.55 : 1.4;
    const ramp = Math.min(1, (now - began) / 800);
    y += ((sp / (o.seconds ?? 60)) * pace * ramp * dt) / 1000;
    const max = end();
    if (y >= max) {
      window.scrollTo(0, max);
      return stop();
    }
    window.scrollTo(0, y);
    seen = window.scrollY;
    ar = requestAnimationFrame(step);
  };
  const onWheel = (e: WheelEvent) => e.deltaY < 0 && stop();
  const onKey = (e: KeyboardEvent) => {
    if (!NAV_KEYS.has(e.key) || (e.key === ' ' && isControl(e.target))) return;
    stop();
  };
  const onPointer = (e: Event) => !isControl(e.target) && stop();
  const listen = (on: boolean) => {
    const f = (on ? window.addEventListener : window.removeEventListener).bind(window) as typeof window.addEventListener;
    f('wheel', onWheel as EventListener, { passive: true });
    f('keydown', onKey as EventListener);
    f('pointerdown', onPointer, { passive: true });
    f('touchstart', onPointer, { passive: true });
  };
  // A site-wide `scroll-behavior: smooth` would turn every per-frame scroll into its own animation.
  let prevBehavior = '';
  function play() {
    if (playing) return;
    prevBehavior = document.documentElement.style.scrollBehavior;
    document.documentElement.style.scrollBehavior = 'auto';
    if (window.scrollY >= end() - 2) window.scrollTo(0, startY());
    y = seen = window.scrollY;
    alast = 0;
    began = performance.now();
    setPlaying(true);
    listen(true);
    ar = requestAnimationFrame(step);
  }
  function stop() {
    if (!playing) return;
    cancelAnimationFrame(ar);
    ar = 0;
    listen(false);
    setPlaying(false);
    document.documentElement.style.scrollBehavior = prevBehavior;
  }

  const onClick = (e: Event) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-play]')) {
      if (playing) stop();
      else play();
      return;
    }
    const el = t.closest<HTMLElement>('[data-seek]');
    if (!el) return;
    stop();
    window.scrollTo({ top: startY() + Number(el.dataset.seek) * span() + 2, behavior: reduce ? 'auto' : 'smooth' });
  };
  root.addEventListener('click', onClick);
  setPlaying(false);

  return () => {
    stop();
    cancelAnimationFrame(raf);
    ro.disconnect();
    window.removeEventListener('scroll', onScroll);
    root.removeEventListener('click', onClick);
  };
}
