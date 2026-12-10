import React, { useState, useEffect, useMemo, useRef } from 'react';
import JSZip from 'jszip';
import Header from './components/Header';
import FileDropzone from './components/FileDropzone';
import SingleForm from './components/SingleForm';
import BatchGrid from './components/BatchGrid';
import DocumentPreview from './components/DocumentPreview';
import CsvImportModal from './components/CsvImportModal';
import AddPlaceholderModal from './components/AddPlaceholderModal';
import AboutModal from './components/AboutModal';
import WelcomeFeatures from './components/WelcomeFeatures';
import TemplateDrawer from './components/TemplateDrawer';
import SignatureModal from './components/SignatureModal';
import ContentComposer from './components/ContentComposer';
import LayoutPanel from './components/LayoutPanel';
import WritingStudio from './components/WritingStudio';
import GuidedTour from './components/GuidedTour';
import { serializeFields } from './layout';
import { DEMO_TEMPLATE, DEMO_SAMPLE_FILE } from './demoData';
import {
  loadTemplateInBrowser,
  generateDocxInBrowser,
  isBrowserTemplate,
  extractPlaceholders
} from './docxEngine';
import { useToast } from './components/ToastProvider';
import { 
  FileText, 
  Table, 
  Sparkles, 
  CheckCircle2, 
  FolderOpen, 
  Layers
} from 'lucide-react';

export default function App() {
  const { addToast } = useToast();
  const [isDark, setIsDark] = useState(() => {
    try {
      const saved = localStorage.getItem('docuforge-theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch { /* ignore */ }
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const [activeTab, setActiveTab] = useState('single'); // 'single' | 'batch'
  const [template, setTemplate] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isSampleLoading, setIsSampleLoading] = useState(false);

  // Single Form State
  const [singleReplacements, setSingleReplacements] = useState({});
  const [isGeneratingSingle, setIsGeneratingSingle] = useState(false);
  const [singleResult, setSingleResult] = useState(null);

  // Batch Grid State
  const [batchRows, setBatchRows] = useState([]);
  const [activeBatchRowIndex, setActiveBatchRowIndex] = useState(0);
  const [isGeneratingBatch, setIsGeneratingBatch] = useState(false);
  const [batchResult, setBatchResult] = useState(null);
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);

  // Digital Signature & Stamp (Suggestion 8)
  const [signatureDataUrl, setSignatureDataUrl] = useState(null);
  const [isGlobalSigOpen, setIsGlobalSigOpen] = useState(false);

  // Smart Conditional Clauses Guard (Suggestion 4)
  const [hiddenClauses, setHiddenClauses] = useState([]);

  // Page Budget Guard (Suggestion 5)
  const [pageBudget, setPageBudget] = useState(2);

  // Reusable Presets & Template Drawer (Suggestion 7)
  const [isTemplateDrawerOpen, setIsTemplateDrawerOpen] = useState(false);

  // Free text typed into the template's writable spaces: { slotId: text }
  const [insertions, setInsertions] = useState({});
  const [activeSlotId, setActiveSlotId] = useState(null);
  const [composerFocusSignal, setComposerFocusSignal] = useState(0);

  // Movable overlay fields (references, serials, dates, body box, custom):
  // absolute placement on the page, auto-suggested and freely draggable.
  const [layoutFields, setLayoutFields] = useState([]);
  const [activeFieldId, setActiveFieldId] = useState(null);
  const [layoutMode, setLayoutMode] = useState(false);

  // Add Custom Placeholder State
  const [isAddPlaceholderOpen, setIsAddPlaceholderOpen] = useState(false);
  const [initialCustomText, setInitialCustomText] = useState('');

  // About & FAQ Modal State
  const [isAboutOpen, setIsAboutOpen] = useState(false);

  // Writing Studio (AI-text detector & humanizer). seedText / applyTarget let the
  // "Write into your template" panel send a slot's text in and take the result back.
  const [studio, setStudio] = useState(null); // null | { tab, text, slotId }

  // First-visit guided tour.
  const [tourOpen, setTourOpen] = useState(false);
  const templateRef = useRef(null);
  templateRef.current = template;
  const loadDemoRef = useRef(null);

  // Status info from backend
  const [serverStatus, setServerStatus] = useState(null);

  // Sync dark class on <html>
  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try { localStorage.setItem('docuforge-theme', isDark ? 'dark' : 'light'); } catch { /* ignore */ }
  }, [isDark]);

  // Initial Load: Check backend health status (starts in a pristine blank slate)
  useEffect(() => {
    const initApp = async () => {
      try {
        const resp = await fetch('/api/status');
        if (resp.ok) {
          const data = await resp.json();
          setServerStatus(data);
        }
      } catch (err) {
        console.error("Backend status check failed:", err);
      }
    };
    initApp();
  }, []);

  const loadSampleTemplate = async (samplePath) => {
    setIsSampleLoading(true);
    try {
      const resp = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: samplePath })
      });
      if (resp.ok) {
        const data = await resp.json();
        setupTemplate(data, true);
      } else {
        setupTemplate(DEMO_TEMPLATE, true);
      }
    } catch (err) {
      console.error("Failed to load sample:", err);
      setupTemplate(DEMO_TEMPLATE, true);
    } finally {
      setIsSampleLoading(false);
    }
  };

  const handleManualLoadSample = async () => {
    if (serverStatus?.samples?.[0]?.path) {
      await loadSampleTemplate(serverStatus.samples[0].path);
    } else {
      try {
        const resp = await fetch('/api/samples');
        if (resp.ok) {
          const data = await resp.json();
          if (data.samples && data.samples.length > 0) {
            await loadSampleTemplate(data.samples[0].filepath || data.samples[0].path);
            return;
          }
        }
      } catch (err) {
        console.warn("Backend not detected, activating offline browser client mode.");
      }
      // Offline / GitHub Pages: load the bundled sample through the in-browser engine.
      try {
        const resp = await fetch(`./samples/${encodeURIComponent(DEMO_SAMPLE_FILE)}`);
        if (!resp.ok) throw new Error('sample missing');
        const blob = await resp.blob();
        const file = new File([blob], DEMO_SAMPLE_FILE, { type: blob.type });
        setupTemplate(await loadTemplateInBrowser(file), true);
      } catch (err) {
        setupTemplate(DEMO_TEMPLATE, true);
      }
    }
  };

  const setupTemplate = (templateData, isDefaultSpace = false) => {
    setTemplate(templateData);
    setInsertions({});
    setHiddenClauses([]);
    setLayoutFields([]);
    setActiveFieldId(null);
    setLayoutMode(false);
    const slots = templateData.content_slots || [];
    setActiveSlotId((slots.find(s => s.primary) || slots[0])?.id || null);

    const initialReplacements = {};
    if (isDefaultSpace) {
      Object.assign(initialReplacements, {
        '[Ranger Unit Name]': 'Aegis Recon Squadron 9',
        '[Rank and Last Name]': 'Commander Valeria Cross',
        '[Specialization Division]': 'Deep Space Plasma Interception',
        '[Assigned Star Sector]': 'Kepler Outpost Sector 4',
        '[Vessel Class]': 'Vanguard Hyper-Cruiser MK-IV',
        '[amount]': '45,000',
        '[X]': '6',
        '[payout timing]': '24 hours',
        '[is fully subsidized by Galactic Council / carries an auxiliary warp-cell surcharge of [amount] Credits]': 'carries an auxiliary warp-cell surcharge of 45,000 Credits',
        '[deducts a spaceport logistics fee of [X]% from each completed mission payout]': 'deducts a spaceport logistics fee of 6% from each completed mission payout',
        '[by quantum hyper-relay or sub-space credit transfer, within [payout timing] of debriefing approval]': 'by quantum hyper-relay or sub-space credit transfer, within 24 hours of debriefing approval'
      });
    }

    templateData.placeholders?.forEach(p => {
      if (!initialReplacements[p.raw]) {
        initialReplacements[p.raw] = p.suggested || '';
      }
    });
    setSingleReplacements(initialReplacements);

    let initialBatch = [];
    if (isDefaultSpace) {
      initialBatch = [
        {
          id: 'rec_1',
          label: 'Aegis Recon Squadron 9',
          replacements: { ...initialReplacements }
        },
        {
          id: 'rec_2',
          label: 'Solaris Nebula Explorers',
          replacements: {
            '[Ranger Unit Name]': 'Solaris Nebula Explorers',
            '[Rank and Last Name]': 'Captain Jaxen Drake',
            '[Specialization Division]': 'Planetary Shielding & Escort',
            '[Assigned Star Sector]': 'Orion Gateway Sector 7',
            '[Vessel Class]': 'Orbital Interceptor Class-A',
            '[amount]': '60,000',
            '[X]': '8',
            '[payout timing]': '12 hours',
            '[is fully subsidized by Galactic Council / carries an auxiliary warp-cell surcharge of [amount] Credits]': 'is fully subsidized by Galactic Council',
            '[deducts a spaceport logistics fee of [X]% from each completed mission payout]': 'deducts a spaceport logistics fee of 8% from each completed mission payout',
            '[by quantum hyper-relay or sub-space credit transfer, within [payout timing] of debriefing approval]': 'by quantum hyper-relay or sub-space credit transfer, within 12 hours of debriefing approval'
          }
        },
        {
          id: 'rec_3',
          label: 'Hyperion Void Walkers',
          replacements: {
            '[Ranger Unit Name]': 'Hyperion Void Walkers',
            '[Rank and Last Name]': 'Lieutenant Kira Vance',
            '[Specialization Division]': 'Asteroid Hazard Demolition',
            '[Assigned Star Sector]': 'Proxima Centauri Alpha',
            '[Vessel Class]': 'Quantum Dreadnought EX',
            '[amount]': '35,000',
            '[X]': '5',
            '[payout timing]': '48 hours',
            '[is fully subsidized by Galactic Council / carries an auxiliary warp-cell surcharge of [amount] Credits]': 'carries an auxiliary warp-cell surcharge of 35,000 Credits',
            '[deducts a spaceport logistics fee of [X]% from each completed mission payout]': 'deducts a spaceport logistics fee of 5% from each completed mission payout',
            '[by quantum hyper-relay or sub-space credit transfer, within [payout timing] of debriefing approval]': 'by quantum hyper-relay or sub-space credit transfer, within 48 hours of debriefing approval'
          }
        }
      ];
    } else {
      initialBatch = [
        {
          id: 'rec_1',
          label: 'Document 1',
          replacements: { ...initialReplacements }
        },
        {
          id: 'rec_2',
          label: 'Document 2',
          replacements: { ...initialReplacements }
        }
      ];
    }

    setBatchRows(initialBatch);
    setActiveBatchRowIndex(0);
    setSingleResult(null);
    setBatchResult(null);
  };

  const handleFileUpload = async (file) => {
    setIsUploading(true);

    // 1. Try local FastAPI backend if running
    try {
      const formData = new FormData();
      formData.append('file', file);
      const resp = await fetch('/api/upload', {
        method: 'POST',
        body: formData
      });
      if (resp.ok) {
        const data = await resp.json();
        setupTemplate(data);
        addToast(
          data.converted_from_pdf
            ? `"${file.name}" converted: the PDF's design is kept as the page background and its text is editable.`
            : `Template "${file.name}" loaded successfully.`,
          'success'
        );
        setIsUploading(false);
        return;
      }
      // The backend answered with a real reason (bad PDF, too large, ...): show it
      // instead of silently falling back to the browser engine.
      let detail = '';
      try { detail = (await resp.json())?.detail || ''; } catch { detail = ''; }
      if (detail) {
        addToast(typeof detail === 'string' ? detail : 'This file could not be used as a template.', 'error');
        setIsUploading(false);
        return;
      }
    } catch {
      // Backend unavailable; continue with the in-browser engine
    }

    // 2. In-browser engine fallback (GitHub Pages & offline): scan, preview and generate locally
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.pdf')) {
        const { convertPdfToDocxFile } = await import('./pdfImport');
        const docxFile = await convertPdfToDocxFile(file);
        const clientParsed = await loadTemplateInBrowser(docxFile);
        clientParsed.converted_from_pdf = true;
        setupTemplate(clientParsed, false);
        addToast(`"${file.name}" converted: the PDF's design is kept as the page background and its text is editable.`, 'success');
      } else if (lower.endsWith('.docx')) {
        const clientParsed = await loadTemplateInBrowser(file);
        setupTemplate(clientParsed, false);
        const fields = clientParsed.placeholders.length;
        const spaces = clientParsed.content_slots.length;
        addToast(
          clientParsed.is_blank_body
            ? `"${file.name}" loaded. It's a blank template, so type your text in "Write into your template".`
            : `"${file.name}" loaded: ${fields} field${fields === 1 ? '' : 's'} and ${spaces} writable space${spaces === 1 ? '' : 's'}.`,
          'success'
        );
      } else {
        addToast("Please upload a Word (.docx) or PDF template.", "warning");
      }
    } catch (parseErr) {
      addToast(`Could not parse template: ${parseErr.message}`, 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const safeFileName = (name, fallback) =>
    (String(name || '').replace(/[^a-zA-Z0-9 ._-]/g, '').trim().slice(0, 100) || fallback);

  const handleGenerateSingle = async (formPayload) => {
    const overlay_fields = serializeFields(layoutFields);
    const payload = { ...formPayload, insertions, overlay_fields };
    setIsGeneratingSingle(true);
    setSingleResult(null);

    if (isBrowserTemplate(template)) {
      try {
        const blob = await generateDocxInBrowser(template.filepath, {
          replacements: payload.replacements,
          hiddenClauses: payload.hidden_clauses,
          insertions,
          overlayFields: overlay_fields
        });
        const title = safeFileName(payload.doc_title, 'Document');
        setSingleResult({
          success: true,
          browser: true,
          title,
          docx_filename: `${title}.docx`,
          docx_download_url: URL.createObjectURL(blob)
        });
        addToast('Word document built in your browser and ready to download.', 'success');
      } catch (err) {
        addToast(`Could not build the document: ${err.message}`, 'error');
      } finally {
        setIsGeneratingSingle(false);
      }
      return;
    }

    try {
      const resp = await fetch('/api/generate/single', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!resp.ok) throw new Error("Backend offline or request failed.");
      const data = await resp.json();
      setSingleResult(data);
      addToast("Document generated successfully!", "success");
    } catch (err) {
      addToast(`Document generation requires local backend. Run 'python run.py' locally for Word COM PDF export.`, "info");
    } finally {
      setIsGeneratingSingle(false);
    }
  };

  const handleGenerateBatch = async (gridPayload) => {
    const overlay_fields = serializeFields(layoutFields);
    const payload = { ...gridPayload, insertions, hidden_clauses: hiddenClauses, overlay_fields };
    setIsGeneratingBatch(true);
    setBatchResult(null);

    if (isBrowserTemplate(template)) {
      try {
        const zip = new JSZip();
        const batchSlug = safeFileName(payload.batch_title, 'DocuForge_Batch');
        const records = [];
        for (const [idx, rec] of payload.records.entries()) {
          const blob = await generateDocxInBrowser(template.filepath, {
            replacements: rec.replacements,
            hiddenClauses,
            insertions,
            overlayFields: overlay_fields
          });
          const label = safeFileName(rec.label, `Recipient_${idx + 1}`);
          const name = `${String(idx + 1).padStart(2, '0')}_${label}.docx`;
          zip.file(name, blob);
          records.push({ id: rec.id, label: rec.label || label, docx: name, docx_url: URL.createObjectURL(blob), pdf: null, replacements: rec.replacements });
        }
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        setBatchResult({
          success: true,
          browser: true,
          batch_title: batchSlug,
          total_records: records.length,
          total_files: records.length,
          zip_filename: `${batchSlug}.zip`,
          zip_download_url: URL.createObjectURL(zipBlob),
          records
        });
        addToast(`Built ${records.length} Word documents in your browser.`, 'success');
      } catch (err) {
        addToast(`Batch build failed: ${err.message}`, 'error');
      } finally {
        setIsGeneratingBatch(false);
      }
      return;
    }

    try {
      const resp = await fetch('/api/generate/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!resp.ok) throw new Error("Batch generation failed");
      const data = await resp.json();
      setBatchResult(data);
      addToast(`Batch generated ${data.total_files} files successfully!`, "success");
    } catch (err) {
      addToast(`Batch export requires local backend. Run 'python run.py' to generate native DOCX and PDF ZIPs.`, "info");
    } finally {
      setIsGeneratingBatch(false);
    }
  };

  const handleOpenFolder = async () => {
    try {
      await fetch('/api/open-output-folder', { method: 'POST' });
    } catch (err) {
      console.error("Open folder failed:", err);
    }
  };

  const handleCsvImport = (newRows, replaceExisting) => {
    if (replaceExisting) {
      setBatchRows(newRows);
      setActiveBatchRowIndex(0);
    } else {
      setBatchRows(prev => [...prev, ...newRows]);
    }
  };

  const handleAddCustomPlaceholder = (newField) => {
    if (!template) return;
    setTemplate(prev => ({
      ...prev,
      placeholders: [...prev.placeholders, newField]
    }));

    setSingleReplacements(prev => ({
      ...prev,
      [newField.raw]: ''
    }));

    setBatchRows(prev => prev.map(row => ({
      ...row,
      replacements: {
        ...row.replacements,
        [newField.raw]: ''
      }
    })));
  };

  // Fields typed into free text (e.g. "[Client Name]") become fill-in fields too.
  const effectiveTemplate = useMemo(() => {
    if (!template) return template;
    const typed = Object.values(insertions).filter(Boolean).join('\n');
    if (!typed.includes('[')) return template;
    const known = new Set((template.placeholders || []).map(p => p.raw));
    const extra = extractPlaceholders(typed)
      .filter(p => !p.is_clause && !known.has(p.raw))
      .map(p => ({ ...p, from_text: true, occurrences: typed.split(p.raw).length - 1, snippets: [] }));
    return extra.length ? { ...template, placeholders: [...(template.placeholders || []), ...extra] } : template;
  }, [template, insertions]);

  const handleSelectSlot = (slotId) => {
    if (!slotId) return;
    setActiveSlotId(slotId);
    setComposerFocusSignal(n => n + 1);
  };

  const composer = (compact) => (
    <ContentComposer
      template={effectiveTemplate}
      insertions={insertions}
      setInsertions={setInsertions}
      activeSlotId={activeSlotId}
      setActiveSlotId={setActiveSlotId}
      focusSignal={composerFocusSignal}
      compact={compact}
      onOpenStudio={(text, slotId) => setStudio({ tab: 'humanize', text, slotId })}
    />
  );

  const layoutPanelEl = (
    <LayoutPanel
      template={effectiveTemplate}
      fields={layoutFields}
      setFields={setLayoutFields}
      activeId={activeFieldId}
      setActiveId={setActiveFieldId}
      layoutMode={layoutMode}
      setLayoutMode={setLayoutMode}
    />
  );

  const updateLayoutField = (id, patch) =>
    setLayoutFields(prev => prev.map(f => (f.id === id ? { ...f, ...patch } : f)));

  const handleOpenAddPlaceholderWithText = (text) => {
    setInitialCustomText(text);
    setIsAddPlaceholderOpen(true);
  };

  loadDemoRef.current = handleManualLoadSample;

  // Offer the tour once, on a visitor's first time, when no template is loaded yet.
  useEffect(() => {
    let done = false;
    try { done = localStorage.getItem('docuforge-tour-done') === '1'; } catch { /* ignore */ }
    if (done) return undefined;
    const t = setTimeout(() => { if (!templateRef.current) setTourOpen(true); }, 900);
    return () => clearTimeout(t);
  }, []);

  const closeTour = () => {
    setTourOpen(false);
    try { localStorage.setItem('docuforge-tour-done', '1'); } catch { /* ignore */ }
  };

  const tourSteps = useMemo(() => [
    {
      title: 'Welcome to DocuForge',
      body: 'Turn one letterhead or form into many finished documents — and check or clean up writing along the way. Here is a quick tour. You can replay it any time from Help.',
    },
    {
      target: 'upload',
      title: 'Start with a template',
      body: 'Drop a Word (.docx) or PDF here — a blank letterhead or a full document. DocuForge finds the blank spaces to write in and the [fields] to fill.',
      placement: 'bottom',
    },
    {
      target: 'studio',
      title: 'Writing Studio',
      body: 'Check any text for AI-generated writing, and rewrite machine-sounding prose into plainer language. It runs entirely on your device — nothing is uploaded.',
    },
    {
      target: 'tools',
      title: 'Document tools',
      body: 'Browse saved templates, set a signature or stamp, and open your output folder. They live here to keep the top bar uncluttered.',
    },
    {
      target: 'compose',
      title: 'Write and fill',
      body: 'Type your letter or fill the [fields]. Your text takes on the template’s own font, size and spacing. (We loaded the demo so you can see it.)',
      placement: 'right',
      before: async () => { if (!templateRef.current && loadDemoRef.current) await loadDemoRef.current(); },
    },
    {
      target: 'preview',
      title: 'See it live',
      body: 'The preview updates as you type. The realistic view shows true Word and PDF pages, with a page-count guard so you never spill onto an extra page.',
      placement: 'left',
    },
    {
      target: 'modes',
      title: 'One document, or hundreds',
      body: 'Stay on a single form, or switch to the batch grid to make a personalised document for every row of a spreadsheet — all zipped together. Then export Word-perfect .docx and PDF. That’s the tour.',
    },
  ], []);

  const activePreviewReplacements = activeTab === 'single'
    ? singleReplacements
    : (batchRows[activeBatchRowIndex]?.replacements || {});

  const activePreviewLabel = activeTab === 'single'
    ? (singleReplacements['[Business Name]'] || 'Single Client')
    : (batchRows[activeBatchRowIndex]?.label || `Client ${activeBatchRowIndex + 1}`);

  return (
    <div className="min-h-screen flex flex-col transition-colors"
      style={{ backgroundColor: 'var(--bg-main)' }}>
      
      {/* Top Header */}
      <Header
        isDark={isDark}
        setIsDark={setIsDark}
        onOpenFolder={handleOpenFolder}
        onLoadSample={handleManualLoadSample}
        isSampleLoading={isSampleLoading}
        onOpenAbout={() => setIsAboutOpen(true)}
        onOpenTemplateDrawer={() => setIsTemplateDrawerOpen(true)}
        onOpenSignatureModal={() => setIsGlobalSigOpen(true)}
        onOpenStudio={() => setStudio({ tab: 'check', text: '' })}
        onStartTour={() => setTourOpen(true)}
      />

      {/* Main Content: Naturally Responsive Container (Scales based on Window Size) */}
      <main className="flex-1 w-full max-w-[1720px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 py-6 space-y-6">
        
        {/* Template Upload / Active Banner */}
        <div data-tour="upload">
          <FileDropzone
            template={template}
            onFileUpload={handleFileUpload}
            isUploading={isUploading}
            onReset={() => setTemplate(null)}
            writableCount={template?.content_slots?.length || 0}
            onOpenAddPlaceholderModal={() => setIsAddPlaceholderOpen(true)}
          />
        </div>

        {/* When no template is loaded, display engaging feature capabilities & demo launcher */}
        {!template && (
          <WelcomeFeatures
            onLoadDemo={handleManualLoadSample}
            isDemoLoading={isSampleLoading}
          />
        )}

        {template && (
          <div className="space-y-6">
            
            {/* Mode Switcher Tabs */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b"
              style={{ borderColor: 'var(--border-color)' }}>
              
              <div data-tour="modes" className="flex items-center space-x-1 p-1 rounded-xl border shadow-xs"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-color)'
                }}>
                <button
                  type="button"
                  onClick={() => setActiveTab('single')}
                  className={`btn-tactile text-xs font-semibold px-4 py-2 rounded-lg flex items-center space-x-2 transition-all cursor-pointer ${
                    activeTab === 'single' ? 'shadow-xs' : 'opacity-70 hover:opacity-100'
                  }`}
                  style={{
                    backgroundColor: activeTab === 'single' ? 'var(--color-primary)' : 'transparent',
                    color: activeTab === 'single' ? '#FFFFFF' : 'var(--text-primary)'
                  }}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>One document</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('batch')}
                  className={`btn-tactile text-xs font-semibold px-4 py-2 rounded-lg flex items-center space-x-2 transition-all cursor-pointer ${
                    activeTab === 'batch' ? 'shadow-xs' : 'opacity-70 hover:opacity-100'
                  }`}
                  style={{
                    backgroundColor: activeTab === 'batch' ? 'var(--color-primary)' : 'transparent',
                    color: activeTab === 'batch' ? '#FFFFFF' : 'var(--text-primary)'
                  }}
                >
                  <Table className="w-3.5 h-3.5" />
                  <span>Many (batch)</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white/20 font-mono">
                    {batchRows.length}
                  </span>
                </button>
              </div>

              <div className="flex items-center space-x-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                <span className="flex items-center space-x-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {template.browser_mode ? 'Runs in your browser' : 'Native Word PDF export'}
                  </span>
                </span>
                <span>•</span>
                <span>Keeps your template’s formatting</span>
              </div>

            </div>

            {/* Responsive Split Workspace: Adapts smoothly across all screen sizes */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              
              {/* Left Column: Form or Grid */}
              <div data-tour="compose" className={activeTab === 'batch' ? 'xl:col-span-8 space-y-6' : 'xl:col-span-7 space-y-6'}>
                {activeTab === 'single' ? (
                  <>
                  <SingleForm
                    template={effectiveTemplate}
                    composer={composer(false)}
                    replacements={singleReplacements}
                    setReplacements={setSingleReplacements}
                    onGenerate={handleGenerateSingle}
                    isGenerating={isGeneratingSingle}
                    generationResult={singleResult}
                    onOpenFolder={handleOpenFolder}
                    onOpenAddPlaceholderModal={() => setIsAddPlaceholderOpen(true)}
                    signatureDataUrl={signatureDataUrl}
                    setSignatureDataUrl={setSignatureDataUrl}
                    hiddenClauses={hiddenClauses}
                    setHiddenClauses={setHiddenClauses}
                  />
                  {layoutPanelEl}
                  </>
                ) : (
                  <>
                  {composer(true)}
                  {layoutPanelEl}
                  <BatchGrid
                    template={effectiveTemplate}
                    rows={batchRows}
                    setRows={setBatchRows}
                    activeRowIndex={activeBatchRowIndex}
                    setActiveRowIndex={setActiveBatchRowIndex}
                    onGenerateBatch={handleGenerateBatch}
                    isGeneratingBatch={isGeneratingBatch}
                    batchResult={batchResult}
                    onOpenFolder={handleOpenFolder}
                    onOpenCsvModal={() => setIsCsvModalOpen(true)}
                    onOpenAddPlaceholderModal={() => setIsAddPlaceholderOpen(true)}
                    globalSignature={signatureDataUrl}
                    setGlobalSignature={setSignatureDataUrl}
                  />
                  </>
                )}
              </div>

              {/* Right Column: Live & Realistic Document Preview */}
              <div data-tour="preview" className={activeTab === 'batch' ? 'xl:col-span-4 sticky top-20' : 'xl:col-span-5 sticky top-20'}>
                <DocumentPreview
                  template={effectiveTemplate}
                  insertions={insertions}
                  activeSlotId={activeSlotId}
                  onSelectSlot={handleSelectSlot}
                  replacements={activePreviewReplacements}
                  activeLabel={activePreviewLabel}
                  hiddenClauses={hiddenClauses}
                  signatureDataUrl={signatureDataUrl}
                  pageBudget={pageBudget}
                  onPageBudgetChange={setPageBudget}
                  onAddCustomFromSelection={handleOpenAddPlaceholderWithText}
                  layoutFields={layoutFields}
                  layoutMode={layoutMode}
                  activeFieldId={activeFieldId}
                  onSelectField={setActiveFieldId}
                  onChangeField={updateLayoutField}
                  onDeselectField={() => setActiveFieldId(null)}
                />
              </div>

            </div>

          </div>
        )}

      </main>

      {/* CSV Import Modal */}
      <CsvImportModal
        isOpen={isCsvModalOpen}
        onClose={() => setIsCsvModalOpen(false)}
        onImport={handleCsvImport}
        template={template}
      />

      {/* Add Custom Placeholder Modal */}
      <AddPlaceholderModal
        isOpen={isAddPlaceholderOpen}
        onClose={() => {
          setIsAddPlaceholderOpen(false);
          setInitialCustomText('');
        }}
        onAdd={handleAddCustomPlaceholder}
        templatePath={template?.filepath}
      />

      {/* About & FAQ Modal */}
      <AboutModal
        isOpen={isAboutOpen}
        onClose={() => setIsAboutOpen(false)}
      />

      {/* Template Workspace Drawer (Suggestion 7) */}
      <TemplateDrawer
        isOpen={isTemplateDrawerOpen}
        onClose={() => setIsTemplateDrawerOpen(false)}
        samples={serverStatus?.samples || []}
        currentTemplatePath={template?.filepath}
        onSelectTemplate={(sample) => loadSampleTemplate(sample.filepath || sample.path)}
      />

      {/* Global Signature Modal (Suggestion 8) */}
      <SignatureModal
        isOpen={isGlobalSigOpen}
        onClose={() => setIsGlobalSigOpen(false)}
        onSave={(sig) => setSignatureDataUrl(sig)}
        currentSignature={signatureDataUrl}
      />

      {/* Writing Studio: AI-text detector & humanizer (all on-device) */}
      <WritingStudio
        isOpen={studio !== null}
        onClose={() => setStudio(null)}
        initialTab={studio?.tab || 'check'}
        initialText={studio?.text || ''}
        onApply={studio?.slotId ? (newText) => {
          setInsertions(prev => ({ ...prev, [studio.slotId]: newText }));
          setActiveSlotId(studio.slotId);
        } : null}
        applyLabel="Put back into template"
      />

      {/* First-visit guided tour (re-openable from Help → Take the tour) */}
      <GuidedTour open={tourOpen} steps={tourSteps} onClose={closeTour} />

    </div>
  );
}
