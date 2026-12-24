import React, { useEffect, useRef, useState } from 'react';
import {
  FileText, Sun, Moon, Clapperboard, FolderOpen, Sparkles, HelpCircle, FolderGit2,
  PenTool, ScanSearch, Wrench, ChevronDown, Compass, BookOpen,
} from 'lucide-react';

/** A click-to-open dropdown that closes on outside click or Escape. */
function Menu({ label, icon: Icon, children, align = 'right', tourId }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        data-tour={tourId}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="btn-tactile text-xs font-semibold px-3 py-2 rounded-xl border flex items-center gap-1.5 transition-all cursor-pointer"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: open ? 'var(--color-primary)' : 'var(--border-color)', color: 'var(--text-secondary)' }}
      >
        <Icon className="w-3.5 h-3.5" />
        <span className="hidden md:inline">{label}</span>
        <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div
          role="menu"
          onClick={() => setOpen(false)}
          className={`absolute z-50 mt-2 w-60 rounded-xl border shadow-xl p-1.5 animate-fadeIn ${align === 'right' ? 'right-0' : 'left-0'}`}
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)' }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon: Icon, title, hint, onClick }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="w-full text-left px-2.5 py-2 rounded-lg flex items-start gap-2.5 cursor-pointer transition-colors hover:bg-[var(--color-primary-light)]"
    >
      <Icon className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--color-primary)' }} />
      <span className="min-w-0">
        <span className="block text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</span>
        {hint && <span className="block text-[11px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>{hint}</span>}
      </span>
    </button>
  );
}

export default function Header({
  isDark,
  setIsDark,
  onOpenFolder,
  onLoadSample,
  isSampleLoading,
  onOpenAbout,
  onOpenTemplateDrawer,
  onOpenSignatureModal,
  onOpenStudio,
  onStartTour,
}) {
  return (
    <header className="sticky top-0 z-40 backdrop-blur-md border-b transition-colors"
      style={{
        backgroundColor: isDark ? 'rgba(11, 15, 23, 0.9)' : 'rgba(255, 255, 255, 0.9)',
        borderColor: 'var(--border-color)',
      }}>
      <div className="w-full max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-12 h-16 flex items-center justify-between gap-3">

        {/* Brand */}
        <div className="flex items-center space-x-3 min-w-0">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shadow-xs shrink-0"
            style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-primary-text)' }}>
            <FileText className="w-5 h-5 stroke-[2.2]" />
          </div>
          <div className="min-w-0">
            <span className="font-bold text-lg tracking-tight block truncate" style={{ color: 'var(--text-primary)' }}>
              DocuForge Studio
            </span>
            <p className="text-xs hidden sm:block truncate" style={{ color: 'var(--text-muted)' }}>
              Documents from templates · AI writing tools
            </p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">

          {/* Primary: load the demo to see everything working */}
          <button
            data-tour="demo"
            onClick={onLoadSample}
            disabled={isSampleLoading}
            className="btn-tactile text-xs font-semibold px-3.5 py-2 rounded-xl flex items-center gap-2 shadow-xs transition-all cursor-pointer"
            style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-primary-text)' }}
            title="Load a ready-made sample so you can try everything without uploading a file"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isSampleLoading ? 'Loading…' : 'Load demo'}</span>
          </button>

          {/* AI detector and humanizer: its own tool, so it gets its own button */}
          <button
            data-tour="studio"
            onClick={onOpenStudio}
            className="btn-tactile text-xs font-semibold px-3 py-2 rounded-xl border flex items-center gap-1.5 transition-all cursor-pointer"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
            title="Check text for AI-generated writing and rewrite machine-sounding prose into plainer language"
          >
            <ScanSearch className="w-3.5 h-3.5" style={{ color: 'var(--color-primary)' }} />
            <span className="hidden md:inline">AI Detector &amp; Humanizer</span>
            <span className="hidden sm:inline md:hidden">AI Detector</span>
          </button>

          {/* Document tools grouped out of the way */}
          <Menu label="Tools" icon={Wrench} tourId="tools">
            <MenuItem icon={FolderGit2} title="Browse templates" hint="Switch between saved and bundled templates" onClick={onOpenTemplateDrawer} />
            <MenuItem icon={PenTool} title="Signature & stamp" hint="Draw or upload a signature for [Signature] fields" onClick={onOpenSignatureModal} />
            <MenuItem icon={FolderOpen} title="Open output folder" hint="Show generated files in the local app" onClick={onOpenFolder} />
          </Menu>

          {/* Help & learning */}
          <Menu label="Help" icon={HelpCircle} tourId="help">
            <MenuItem icon={Clapperboard} title="How it works" hint="A short scroll-through of one template becoming a batch" onClick={() => { window.location.href = 'story.html'; }} />
            <MenuItem icon={Compass} title="Take the tour" hint="A short walkthrough of how DocuForge works" onClick={onStartTour} />
            <MenuItem icon={BookOpen} title="About & FAQ" hint="How the engine, detector and privacy work" onClick={onOpenAbout} />
          </Menu>

          {/* Dark / Light toggle */}
          <button
            onClick={() => setIsDark(!isDark)}
            aria-label="Toggle dark and light theme"
            className="btn-tactile p-2 rounded-xl border transition-all cursor-pointer"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
          </button>
        </div>
      </div>
    </header>
  );
}
