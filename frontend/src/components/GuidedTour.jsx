import React, { useCallback, useEffect, useState } from 'react';
import { X, ArrowRight, ArrowLeft, Compass, Check } from 'lucide-react';

/**
 * A first-visit walkthrough. Each step may point at a real element (by its
 * `data-tour` attribute); the element is spotlit and a card explains it. Steps can
 * run a `before` action first (load the demo, switch tab) and the tour waits for the
 * target to appear, so it works even when parts of the UI only exist after a template
 * is loaded. A step with no target shows a centered card.
 *
 * steps: [{ target?, title, body, placement?, before?: () => void | Promise, spotlightPad? }]
 */

const CARD_W = 340;
const GAP = 14;

function useTarget(step, active) {
  const [rect, setRect] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    let raf = 0;
    setReady(false);
    setRect(null);

    const find = () => (step.target ? document.querySelector(`[data-tour="${step.target}"]`) : null);
    const measure = () => {
      const el = find();
      if (el) {
        el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
        setRect(el.getBoundingClientRect());
      } else {
        setRect(null);
      }
    };

    const run = async () => {
      if (step.before) { try { await step.before(); } catch { /* keep going */ } }
      if (cancelled) return;
      setReady(true); // show the card now; it sits centered until the target resolves
      // Poll briefly for a target that is still rendering (e.g. after loading the demo).
      const deadline = Date.now() + (step.target ? 4000 : 0);
      const tick = () => {
        if (cancelled) return;
        const el = find();
        if (el || !step.target || Date.now() > deadline) {
          measure();
          return;
        }
        raf = requestAnimationFrame(tick);
      };
      tick();
    };
    run();

    const onMove = () => { const el = find(); if (el) setRect(el.getBoundingClientRect()); };
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    const interval = setInterval(onMove, 300); // follow layout shifts while the step is shown
    return () => { cancelled = true; cancelAnimationFrame(raf); clearInterval(interval); window.removeEventListener('resize', onMove); window.removeEventListener('scroll', onMove, true); };
  }, [step, active]);

  return { rect, ready };
}

function cardPosition(rect, placement) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!rect) return { left: vw / 2 - CARD_W / 2, top: Math.max(vh / 2 - 150, 24), arrow: null };

  const below = rect.bottom + GAP;
  const above = rect.top - GAP;
  const wantAbove = placement === 'top' || (placement !== 'bottom' && below > vh - 220 && above > 240);
  let top = wantAbove ? null : below;
  let bottom = wantAbove ? vh - above : null;
  let left = Math.min(Math.max(rect.left + rect.width / 2 - CARD_W / 2, 16), vw - CARD_W - 16);
  // Side placement when the target is tall (a whole column).
  if (placement === 'left' || placement === 'right' || (rect.height > vh * 0.6 && !placement)) {
    const onLeft = placement === 'left' || rect.left > vw - rect.right;
    left = onLeft ? Math.max(rect.left - CARD_W - GAP, 16) : Math.min(rect.right + GAP, vw - CARD_W - 16);
    top = Math.min(Math.max(rect.top, 16), vh - 240);
    bottom = null;
  }
  return { left, top, bottom, arrow: wantAbove ? 'bottom' : 'top' };
}

export default function GuidedTour({ open, steps, onClose }) {
  const [i, setI] = useState(0);
  const total = steps.length;
  const step = steps[Math.min(i, total - 1)] || {};
  const { rect, ready } = useTarget(step, open);
  const finish = useCallback(() => { setI(0); onClose(); }, [onClose]);

  useEffect(() => { if (open) setI(0); }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') finish();
      else if (e.key === 'ArrowRight') setI((n) => Math.min(n + 1, total - 1));
      else if (e.key === 'ArrowLeft') setI((n) => Math.max(n - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, total, finish]);

  if (!open) return null;

  const pad = step.spotlightPad ?? 8;
  const hole = rect
    ? { left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }
    : null;
  const p = cardPosition(rect, step.placement);
  const isLast = i >= total - 1;

  return (
    <div className="fixed inset-0 z-[60]" aria-live="polite" role="dialog" aria-label="Product tour">
      {/* Backdrop with a hole punched over the target (box-shadow spread darkens the rest). */}
      {hole ? (
        <div className="absolute rounded-xl transition-all duration-300 pointer-events-none"
          style={{ left: hole.left, top: hole.top, width: hole.width, height: hole.height, boxShadow: '0 0 0 9999px rgba(2, 6, 12, 0.72)', border: '2px solid var(--color-primary)' }} />
      ) : (
        <div className="absolute inset-0" style={{ backgroundColor: 'rgba(2, 6, 12, 0.72)' }} onClick={finish} />
      )}

      {/* Card */}
      <div
        className="absolute rounded-2xl border shadow-2xl p-5 animate-fadeIn"
        style={{ width: CARD_W, maxWidth: 'calc(100vw - 32px)', left: p.left, top: p.top, bottom: p.bottom, backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', opacity: ready ? 1 : 0, transition: 'opacity 0.15s' }}
      >
        <div className="flex items-center justify-between mb-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
            style={{ backgroundColor: 'var(--color-primary-light)', color: 'var(--color-primary)' }}>
            <Compass className="w-3 h-3" />Step {i + 1} of {total}
          </span>
          <button type="button" onClick={finish} aria-label="Close tour" className="p-1 rounded-lg cursor-pointer hover:bg-[var(--bg-subtle)]" style={{ color: 'var(--text-muted)' }}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <h3 className="text-base font-bold mb-1.5" style={{ color: 'var(--text-primary)' }}>{step.title}</h3>
        <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{step.body}</p>

        <div className="flex items-center justify-between mt-4">
          <div className="flex gap-1" aria-hidden="true">
            {steps.map((_, n) => (
              <span key={n} className="w-1.5 h-1.5 rounded-full transition-colors" style={{ backgroundColor: n === i ? 'var(--color-primary)' : 'var(--border-color)' }} />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {i > 0 && (
              <button type="button" onClick={() => setI((n) => Math.max(n - 1, 0))}
                className="btn-tactile text-xs font-semibold px-3 py-2 rounded-xl border flex items-center gap-1.5 cursor-pointer"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}>
                <ArrowLeft className="w-3.5 h-3.5" />Back
              </button>
            )}
            <button type="button" onClick={() => (isLast ? finish() : setI((n) => n + 1))}
              className="btn-tactile text-xs font-bold px-4 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-primary-text)' }}>
              {isLast ? <>Done<Check className="w-3.5 h-3.5" /></> : <>Next<ArrowRight className="w-3.5 h-3.5" /></>}
            </button>
          </div>
        </div>

        {i === 0 && (
          <button type="button" onClick={finish} className="mt-2 text-[11px] underline cursor-pointer" style={{ color: 'var(--text-muted)' }}>
            Skip the tour
          </button>
        )}
      </div>
    </div>
  );
}
