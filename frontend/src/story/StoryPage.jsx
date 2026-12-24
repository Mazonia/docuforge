import React, { useEffect, useRef } from 'react';
import { ArrowRight, FileText, Pause, Play } from 'lucide-react';
import { DocsFilm, CHAPTERS } from './film/docs';
import { mountFilm } from './film/player';

const LIGHT = { bg: [248, 250, 252], paper: [248, 250, 252], ink: [15, 23, 42], accent: [0, 139, 142], accent2: [5, 150, 105], dark: false };
const DARK = { bg: [8, 11, 18], paper: [8, 11, 18], ink: [226, 232, 240], accent: [0, 206, 209], accent2: [16, 185, 129], dark: true };
const FONT = '"Plus Jakarta Sans", system-ui, sans-serif';
const fx = (a, b, c = 2, d = 2) => `${a},${b},${c},${d}`;

const COPY = {
  org: 'Northfield Training Institute',
  title: 'Certificate of Completion',
  labels: {
    template: 'Your template, as designed',
    fields: 'Fields in [brackets]',
    sheet: 'One row per person',
    match: 'Columns matched to fields by name',
    stack: 'One finished page per row',
    layout: 'Margins and letterhead unchanged',
    pdf: 'PDF',
    word: 'Word',
    email: 'Emailed copies',
  },
};

const STEPS = [
  { at: fx(0.16, 0.19, 0.31, 0.34), k: 'Data', h: 'Add the people.', b: 'Type the values into a form for one document, or bring in a spreadsheet with one row per person. Column names that match a field are linked for you.' },
  { at: fx(0.35, 0.38, 0.49, 0.52), k: 'Match', h: 'Each column fills its field.', b: 'Full name goes to [Full name], Course to [Course]. A column the template does not use is left out, and a field with no column is flagged before anything is made.' },
  { at: fx(0.53, 0.56, 0.66, 0.69), k: 'Generate', h: 'One template, every document.', b: 'DocuForge writes one finished page per row. Fonts, logos, letterheads and margins stay where you put them, because only the bracketed text changes.' },
  { at: fx(0.7, 0.73, 0.82, 0.85), k: 'Check', h: 'Open any copy before it goes out.', b: 'Page view shows each document as it will print, so a long name that wraps or a date in the wrong format is caught on screen, not on paper.' },
  { at: fx(0.86, 0.89, 0.95, 0.965), k: 'Send', h: 'Download them all, or email each one.', b: 'Save the batch as Word and PDF files in a single zip. In the desktop version you can also email each person their own copy from your mail account.' },
];

export default function StoryPage() {
  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const paperRef = useRef(null);

  useEffect(() => {
    const isDark = () => document.documentElement.classList.contains('dark');
    const film = new DocsFilm(canvasRef.current, paperRef.current, isDark() ? DARK : LIGHT, FONT, COPY);
    let last = -1;
    const unmount = mountFilm({
      root: rootRef.current,
      stage: stageRef.current,
      chapters: CHAPTERS.map((c) => c.p),
      seconds: 50,
      hooks: {
        resize: (w, h, dpr) => film.resize(w, h, dpr),
        draw: (p) => {
          last = p;
          film.draw(p);
        },
      },
    });
    const mo = new MutationObserver(() => {
      film.sheet.setPalette(isDark() ? DARK : LIGHT);
      if (last >= 0) film.draw(last);
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => {
      unmount();
      mo.disconnect();
    };
  }, []);

  const side = 'absolute inset-x-4 sm:inset-x-6 lg:inset-x-auto lg:left-[max(24px,calc((100vw-1240px)/2+24px))] lg:w-[400px]';
  const cap = `${side} bottom-[84px] lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2`;
  const card = 'rounded-2xl bg-[var(--bg-main)]/85 backdrop-blur-md p-5 lg:bg-transparent lg:backdrop-blur-none lg:p-0';
  const kicker = 'text-sm font-semibold text-[#008b8e] dark:text-[#2ee5e8]';
  const h2 = 'mt-1.5 text-[26px] sm:text-[34px] font-bold leading-[1.1] tracking-tight text-[var(--text-primary)]';
  const body = 'mt-3 text-[15px] leading-relaxed text-[var(--text-secondary)]';
  const btn = 'inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm sm:text-base font-semibold transition-colors';
  const primary = `${btn} bg-[var(--color-primary)] text-[var(--color-primary-text)] hover:bg-[var(--color-primary-hover)]`;

  return (
    <div className="min-h-screen text-[var(--text-primary)]">
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[var(--border-color)] bg-[var(--bg-card)]/90 px-4 backdrop-blur-xl sm:px-6">
        <a href="./" className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--color-primary)] text-[var(--color-primary-text)]">
            <FileText className="h-5 w-5 stroke-[2.2]" />
          </span>
          <span className="text-lg font-bold tracking-tight">
            DocuForge<span className="hidden sm:inline"> Studio</span>
          </span>
        </a>
        <a href="./" className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--color-primary)] px-3.5 py-2 text-sm font-semibold text-[var(--color-primary-text)] hover:bg-[var(--color-primary-hover)]">
          Open<span className="hidden sm:inline"> the studio</span> <ArrowRight className="h-4 w-4" />
        </a>
      </header>

      <section ref={rootRef} className="relative h-[800vh]" aria-label="How DocuForge fills a template, as you scroll">
        <div ref={stageRef} className="sticky top-16 h-[calc(100svh-4rem)] overflow-hidden">
          <canvas ref={paperRef} className="absolute inset-0 h-full w-full" aria-hidden />
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden />
          <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 hidden w-[42%] bg-gradient-to-r from-[var(--bg-main)] via-[var(--bg-main)]/85 to-transparent lg:block" />

          <div data-fx={fx(-1, -1, 0.12, 0.16)} className={`${side} top-[5%] lg:top-1/2 lg:w-[520px] lg:-translate-y-1/2`}>
            <p className={kicker}>Certificates, letters, contracts, invoices</p>
            <h1 className="mt-3 text-[34px] font-extrabold leading-[1.05] tracking-tight sm:text-[48px] lg:text-[54px]" style={{ textWrap: 'balance' }}>
              Design the document once. Fill it for everyone.
            </h1>
            <p className="mt-4 max-w-[460px] text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
              Mark the parts that change in [brackets], add a list of names, and get one finished document per person. Scroll to watch a batch of certificates being made.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <a href="./" className={primary}>
                Open the studio <ArrowRight className="h-4 w-4" />
              </a>
              <button type="button" data-play data-label="the walkthrough" className={`${btn} border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:border-[var(--color-primary)]`}>
                <span className="fk-off inline-flex items-center gap-2">
                  <Play className="h-4 w-4" /> Play the walkthrough
                </span>
                <span className="fk-on inline-flex items-center gap-2">
                  <Pause className="h-4 w-4" /> Pause
                </span>
              </button>
            </div>
          </div>

          {STEPS.map((s) => (
            <div key={s.k} data-fx={s.at} className={cap}>
              <div className={card}>
                <p className={kicker}>{s.k}</p>
                <h2 className={h2}>{s.h}</h2>
                <p className={body}>{s.b}</p>
              </div>
            </div>
          ))}

          <div data-fx={fx(0.965, 0.985)} className={cap}>
            <div className={card}>
              <p className={kicker}>Try it</p>
              <h2 className={h2}>Bring your own template.</h2>
              <p className={body}>
                Open the studio, load the demo to see a filled batch straight away, or drop in your own Word or PDF file. Your documents stay on your device.
              </p>
              <div className="mt-5">
                <a href="./" className={primary}>
                  Open the studio <ArrowRight className="h-4 w-4" />
                </a>
              </div>
            </div>
          </div>

          <div className="absolute inset-x-0 bottom-0">
            <div className="mx-auto flex max-w-[1240px] items-center gap-4 px-4 pb-4 sm:px-6 sm:pb-5">
              <button
                type="button"
                data-play
                data-label="the walkthrough"
                className="grid h-8 w-8 flex-none place-items-center rounded-full border border-[var(--border-color)] bg-[var(--bg-card)]/80 text-[var(--text-primary)] hover:border-[var(--color-primary)]"
              >
                <Play className="fk-off h-3.5 w-3.5" />
                <Pause className="fk-on h-3.5 w-3.5" />
              </button>
              <div className="relative flex-1">
                <div className="relative h-[3px] overflow-hidden rounded-full bg-[var(--border-color)]">
                  <div data-bar className="absolute inset-0 origin-left scale-x-0 bg-[#00a9ac] dark:bg-[var(--color-primary)]" />
                </div>
                <span data-head aria-hidden className="absolute left-0 top-1/2 -ml-[5px] -mt-[5px] h-[10px] w-[10px] rounded-full bg-[#00a9ac] ring-4 ring-[#00a9ac]/20 dark:bg-[var(--color-primary)]" />
                <div className="absolute inset-x-0 -top-[26px]">
                  {CHAPTERS.map((c, i) => (
                    <button
                      key={c.t}
                      type="button"
                      data-chap
                      data-seek={c.p + 0.004}
                      className="df-chap absolute -translate-x-1/2 whitespace-nowrap px-1 text-[12px] font-semibold"
                      style={{ left: `${c.p * 100}%` }}
                      aria-label={`Jump to ${c.t}`}
                    >
                      <span className={i === 0 || i === CHAPTERS.length - 1 ? '' : 'max-md:hidden'}>{c.t}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-[var(--border-color)] px-4 py-8 text-sm text-[var(--text-muted)] sm:px-6">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-3">
          <span>DocuForge Studio. Free to use, and your files stay on your device.</span>
          <a href="./" className="font-semibold text-[#008b8e] hover:underline dark:text-[#2ee5e8]">
            Open the studio
          </a>
        </div>
      </footer>
    </div>
  );
}
