import React, { useRef, useCallback } from 'react';
import { resolveFieldText } from '../layout';

/**
 * A transparent layer, sized to the printed page, that renders every overlay
 * field as a draggable / resizable box. Positions are stored as percentages of
 * the page, so what you see here is exactly where the text lands in the .docx.
 */
export default function LayoutOverlay({
  fields = [],
  activeId,
  onSelect,
  onChange,
  replacements = {},
}) {
  const layerRef = useRef(null);
  const drag = useRef(null);

  const onPointerMove = useCallback((e) => {
    const d = drag.current;
    const layer = layerRef.current;
    if (!d || !layer) return;
    const rect = layer.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dxPct = ((e.clientX - d.startX) / rect.width) * 100;
    const dyPct = ((e.clientY - d.startY) / rect.height) * 100;

    if (d.mode === 'move') {
      const xPct = Math.max(0, Math.min(98, d.orig.xPct + dxPct));
      const yPct = Math.max(0, Math.min(98, d.orig.yPct + dyPct));
      onChange(d.id, { xPct: Math.round(xPct * 10) / 10, yPct: Math.round(yPct * 10) / 10 });
    } else {
      const wPct = Math.max(6, Math.min(100 - d.orig.xPct, d.orig.wPct + dxPct));
      onChange(d.id, { wPct: Math.round(wPct * 10) / 10 });
    }
  }, [onChange]);

  const endDrag = useCallback(() => {
    drag.current = null;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', endDrag);
    document.body.style.userSelect = '';
  }, [onPointerMove]);

  const startDrag = (e, field, mode) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect?.(field.id);
    drag.current = {
      id: field.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      orig: { xPct: field.xPct, yPct: field.yPct, wPct: field.wPct },
    };
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', endDrag);
  };

  return (
    <div ref={layerRef} className="absolute inset-0 z-20">
      {fields.map((f) => {
        const isActive = f.id === activeId;
        const resolved = resolveFieldText(f.text, replacements);
        const align = f.align === 'both' ? 'left' : (f.align || 'left');
        return (
          <div
            key={f.id}
            onPointerDown={(e) => startDrag(e, f, 'move')}
            onClick={(e) => { e.stopPropagation(); onSelect?.(f.id); }}
            className="absolute group cursor-move rounded-md transition-shadow"
            style={{
              left: `${f.xPct}%`,
              top: `${f.yPct}%`,
              width: `${f.wPct}%`,
              padding: '3px 5px',
              textAlign: align,
              border: `1.5px ${isActive ? 'solid' : 'dashed'} ${isActive ? 'var(--color-primary)' : 'rgba(0,206,209,0.5)'}`,
              backgroundColor: isActive ? 'var(--color-primary-light)' : 'rgba(0,206,209,0.06)',
              boxShadow: isActive ? '0 4px 14px -4px rgba(0,206,209,0.5)' : 'none',
              fontSize: f.fontSize ? `${Math.max(7, f.fontSize * 0.9)}px` : '10px',
              lineHeight: 1.35,
              color: 'var(--text-primary)',
            }}
            title="Drag to move · drag the right edge to resize"
          >
            {/* kind tag */}
            <span
              className="absolute -top-2 left-1 px-1 rounded text-[8px] font-bold uppercase tracking-wide pointer-events-none"
              style={{
                backgroundColor: isActive ? 'var(--color-primary)' : 'var(--bg-card)',
                color: isActive ? '#04171b' : 'var(--text-muted)',
                border: isActive ? 'none' : '1px solid var(--border-color)',
              }}
            >
              {f.kind}
            </span>

            {f.label && <span className="font-bold">{f.label} </span>}
            <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{resolved || 'empty'}</span>

            {/* resize handle */}
            <span
              onPointerDown={(e) => startDrag(e, f, 'resize')}
              className={`absolute top-0 right-0 h-full w-1.5 cursor-ew-resize ${isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
              style={{ backgroundColor: 'var(--color-primary)', borderRadius: '0 4px 4px 0' }}
            />
          </div>
        );
      })}
    </div>
  );
}
