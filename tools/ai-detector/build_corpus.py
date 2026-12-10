"""Collects labelled human / AI passages into one JSONL file for featurize.mjs.

Usage: python build_corpus.py <data-dir> <out.jsonl>
See README.md for where each file in <data-dir> comes from.
"""
import hashlib
import json
import random
import re
import sys
from collections import Counter
from pathlib import Path

import pandas as pd

D = Path(sys.argv[1])
OUT = Path(sys.argv[2])
random.seed(7)

FAMILIES = [
    ("openai", r"gpt|chatgpt|davinci|^o[134]-|^o3|openai"), ("anthropic", r"claude"),
    ("google", r"gemini|gemma|palm|bard"), ("meta", r"llama"), ("deepseek", r"deepseek"),
    ("qwen", r"qwen|qwq"), ("mistral", r"mistral|mixtral|magistral|ministral"), ("xai", r"grok"),
]


def family(model):
    m = (model or "").lower()
    if "distill" in m:
        return "other"
    for name, pat in FAMILIES:
        if re.search(pat, m):
            return name
    return "other"


rows = []


def add(text, label, source, domain, model="human", group=None, role="train"):
    if not isinstance(text, str) or len(text) < 350:
        return
    rows.append(dict(text=text[:9000], label=label, source=source, domain=domain, model=model,
                     family=family(model) if label else "human", role=role,
                     group=group or hashlib.md5(text[:200].encode()).hexdigest()))


def jsonl(name):
    p = D / name
    if not p.exists():
        print("missing", name)
        return
    for line in p.open(encoding="utf8", errors="ignore"):
        try:
            yield json.loads(line)
        except ValueError:
            pass


# HAP-E: the same 8,290 passages continued by people and by models, six genres.
hape = {"hape_human2": ("human", 0), "hape_gpt4o": ("gpt-4o", 1), "hape_gpt4omini": ("gpt-4o-mini", 1), "hape_llama70": ("llama-3-70b-instruct", 1)}
for f, (model, label) in hape.items():
    for r in pd.read_parquet(D / f"{f}.parquet").itertuples():
        key, _ = r.doc_id.split("@")
        n = int(hashlib.md5(key.encode()).hexdigest(), 16) % 4
        if label and list(hape).index(f) - 1 != n % 3:
            continue
        add(r.text, label, "hape", key.split("_")[0], model, "hape" + key)

# LLMTrace (English half)
for r in jsonl("llmtrace_eng.jsonl"):
    if r.get("lang") != "eng":
        continue
    ai = r["label"] == "ai"
    add(r["text"], int(ai), "llmtrace", r["data_type"], r["model"] if ai else "human", "lt" + str(r["topic_id"]))

# HC3: people and ChatGPT answering the same questions
per_dom = Counter()
for r in jsonl("hc3.jsonl"):
        dom = r["source"]
        per_dom[dom] += 1
        if per_dom[dom] > 4000:
            continue
        g = "hc3" + hashlib.md5(r["question"].encode()).hexdigest()
        if r["human_answers"]:
            add(max(r["human_answers"], key=len), 0, "hc3", dom, "human", g)
        if r["chatgpt_answers"] and random.random() < 0.7:
            add(r["chatgpt_answers"][0], 1, "hc3", dom, "chatgpt", g)

# Chatbot Arena: prose answers from 2025 models
per_model = Counter()
for r in jsonl("arena_0.jsonl"):
    t = r["text"]
    if "```" in t or t.count("|") > 8 or t.count("$") > 6:
        continue
    prose = [p for p in re.split(r"\n+", t) if len(p.split()) >= 22 and not re.match(r"\s*(#|[-*+] |\d+[.)])", p)]
    text = "\n\n".join(prose)
    if len(text.split()) < 70 or per_model[r["model"]] >= 320:
        continue
    per_model[r["model"]] += 1
    add(text, 1, "arena", "chat", r["model"], "ar" + r["id"])

# coai: arXiv abstracts and the same abstracts rewritten by late-2025 models
x = pd.read_parquet(D / "coai.parquet")
for lab, part in x.groupby("label"):
    for r in part.sample(len(part), random_state=3).head(11000).itertuples():
        add(r.text, int(lab), "coai", "abstract", r.model_name if lab else "human")

# Essays by English learners (IELTS practice), mostly for training on fair treatment;
# every sixth one is kept back to measure false alarms.
x = pd.read_csv(D / "ielts.csv").drop_duplicates("essay").sample(3600, random_state=5)
for i, t in enumerate(x.essay.astype(str)):
    add(t, 0, "exam_ielts" if i % 6 == 0 else "ielts", "essay", role="exam" if i % 6 == 0 else "train")

# Student essays and LLM essays written for the same school prompts
for name in ("essays_mix.jsonl", "essays_mix_test.jsonl"):
    for r in jsonl(name):
        t = r.get("essay", "")
        a, b = t.rfind("Essay: "), t.find("Determine if the essay")
        if a == -1 or b == -1:
            continue
        ai = "Large Language Model. </s>" in t[b:]
        add(t[a + 7:b].strip(), int(ai), "essays", "student", "llm-essay" if ai else "human")

# Student essays by 2026 models. Split by prompt, so the exam half is on topics
# the detector never saw written by these models.
EXAM_PROMPTS = {'"A Cowboy Who Rode the Waves"', "Cell phones at school", "Distance learning", "Exploring Venus",
                "Facial action coding system", "Mandatory extracurricular activities", "Seeking multiple opinions", "The Face on Mars"}
for r in pd.read_csv(D / "ai_essays.csv").itertuples():
    exam = r.prompt_name in EXAM_PROMPTS
    add(r.text, 1, "exam_essays" if exam else "essays2026", "student", r.model, role="exam" if exam else "train")

# DetectRL: matched arXiv / news / story / review text, plus rewritten AI text (test only)
for f, model in [("Claude-instant", "claude-instant"), ("Google-PaLM", "google-palm"), ("ChatGPT", "chatgpt"), ("Llama-2-70b", "llama-2-70b")]:
    p = D / f"drl_multi_llms_{f}_test.json"
    if p.exists():
        for r in json.load(p.open(encoding="utf8")):
            ai = r.get("label") != "human"
            add(r["text"], int(ai), "detectrl", r.get("data_type", "x"), model if ai else "human")
for f in ["polish", "dipper", "back_translation"]:
    p = D / f"drl_paraphrase_{f}_llm_test.json"
    if p.exists():
        for r in json.load(p.open(encoding="utf8")):
            if r.get("label") != "human":
                add(r["text"], 1, "attack_" + f, r.get("data_type", "x"), r.get("llm_type", "x"), role="exam")

# Exam sets: never trained on
for r in jsonl("ts_ai.jsonl"):
    add(r["text"], 1, "exam2026", r["genre"], r["source"], role="exam")
for n, f in [("wikipedia", "ts_wiki.jsonl"), ("academic", "ts_pmc.jsonl")]:
    for r in jsonl(f):
        add(r["text"], 0, "exam2026", n, role="exam")
for name in ["TOEFL_real_91", "CollegeEssay_real_70", "CS224N_real_145"]:
    p = D / f"{name}.json"
    if p.exists():
        for r in json.load(p.open(encoding="utf8")):
            add(r["document"] if isinstance(r, dict) else r, 0, name, "student", role="exam")

seen, kept = set(), []
for r in rows:
    h = hashlib.md5(re.sub(r"\W", "", r["text"].lower())[:400].encode()).hexdigest()
    if h not in seen:
        seen.add(h)
        kept.append(r)
random.shuffle(kept)
with OUT.open("w", encoding="utf8") as o:
    for i, r in enumerate(kept):
        o.write(json.dumps({"id": i, **r}) + "\n")
c = Counter((r["role"], r["source"], r["label"]) for r in kept)
for k in sorted(c):
    print(k, c[k])
print(Counter(r["family"] for r in kept if r["role"] == "train"))
