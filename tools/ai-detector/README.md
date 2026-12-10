# AI-text detector — training & evaluation

This folder builds the model that the DocuForge Writing Studio
(`frontend/src/aiText/`) ships. The app only *runs* the model; everything that
decides what it knows lives here, so the numbers shown to users can be reproduced.

## What the detector is

A single logistic-regression model over two kinds of feature, both computed by the
app's own `frontend/src/aiText/features.js` (imported here, so training and runtime
measure text identically):

- **Hashed word and syntax n-grams** (2^17 buckets). Names and numbers are masked so
  the model keys on phrasing, not topic.
- **40 interpretable style measurements** — sentence-length variation, stock
  vocabulary and phrases, trailing "-ing" clauses, lists of three, contractions,
  first person, punctuation rates, and so on.

Weights are quantised to int8 and written to `frontend/src/aiText/model.{json,bin}`
(about 1.2 MB total). A second multinomial model guesses the model *family* and is
reported only as a hint.

## Why the accuracy numbers are trustworthy

- **Leave-one-source-out calibration.** The score→error-rate tables are built from
  predictions made by models that never saw the source being scored. A user pasting
  text unlike anything in training gets error rates that already include that penalty.
- **Every source weighted equally** in calibration, so a large corpus cannot flatter
  the thresholds.
- **A held-out exam set never used in training or calibration**: a 2026 control corpus
  (TextSight), 2026 student essays (Claude Sonnet 5.5 / Haiku 5.5, GPT-5.4-mini,
  Gemini 3.8 Flash), English-learner essays (IELTS/TOEFL), US college essays, Stanford
  abstracts, and older paraphrase-attack text. `evaluate.mjs` runs the shipped model
  over these exactly as the browser does and writes `frontend/src/aiText/report.json`,
  which drives the app's *How accurate is this?* tab.

The detector is deliberately tuned for a low false-positive rate: catching every AI
text matters less than not accusing innocent writers. It cannot prove authorship, and
the UI says so.

## Data sources

All public, used under their own licences (collect them into `<data-dir>`):

| Corpus | Use |
|---|---|
| HAP-E (`browndw/human-ai-parallel-corpus`) | Same passages written by people and by GPT-4o / Llama-3-70B |
| LLMTrace (`iitolstykh/LLMTrace_classification`, English) | 2024–2025 models, 8 domains |
| HC3 (`Hello-SimpleAI/HC3`) | Human vs ChatGPT answers to the same questions |
| Chatbot Arena (`lmarena-ai/arena-human-preference-140k`) | 2025 chat models, prose answers |
| coai (`coai/ai-text-detection-training`) | arXiv abstracts rewritten by late-2025 models |
| DetectRL (`NLP2CT/DetectRL`) | Matched text + paraphrase-attack exam sets |
| IELTS (`chillies/IELTS-writing-task-2-evaluation`) | English-learner essays (fairness) |
| TextSight 2026, ChatGPT-Detector-Bias, `dropslop/ai-tells-student-essays` | **Exam only** |

## Reproduce

```bash
python -m venv venv && venv/Scripts/pip install pandas pyarrow scikit-learn scipy fsspec aiohttp
python build_corpus.py <data-dir> corpus.jsonl     # label, dedupe, split (exam sets held out)
node   featurize.mjs   corpus.jsonl   feat          # app's own feature code -> arrays
python explore.py      feat                          # leave-one-source-out AUC / TPR sweep
python train.py        feat ../../frontend/src/aiText # writes model.json + model.bin
node   evaluate.mjs    corpus.jsonl ../../frontend/src/aiText/report.json
```

`build_corpus.py` has the per-source handling; the exam sets (`role: "exam"`) are never
trained or calibrated on.
