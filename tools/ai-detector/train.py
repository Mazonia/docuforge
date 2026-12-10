"""Trains the detector and writes model.json + model.bin for the app.

Usage: python train.py <feature-dir> <frontend/src/aiText>

Calibration uses scores for sources the scoring model never saw (leave-one-source-out),
so the error rates shown to users include the drop that comes with unfamiliar writing.
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import scipy.sparse as sp
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

from explore import load, weights

F, OUT = Path(sys.argv[1]), Path(sys.argv[2])
ALPHA, C = 0.05, 4
EDGES = [100, 160, 240, 10**6]

X, S, m, info = load()
tr = (m.role == "train").values
y = m.label.values
mu, sd = S[tr].mean(0), S[tr].std(0) + 1e-6
Z = np.clip((S - mu) / sd, -4, 4)
A = sp.hstack([X, sp.csr_matrix(Z * ALPHA)]).tocsr().astype(np.float32)


def fit(mask):
    return LogisticRegression(C=C, max_iter=150).fit(A[mask], y[mask], sample_weight=weights(m[mask].reset_index(drop=True)))


oof = np.full(len(m), np.nan)
for src in sorted(m.source[tr].unique()):
    te = tr & (m.source == src).values
    oof[te] = fit(tr & ~te).decision_function(A[te])
    if len(set(y[te])) == 2:
        print(f"unseen source {src:9s} AUC {roc_auc_score(y[te], oof[te]):.3f}", flush=True)

final = fit(tr)
w, style_w = final.coef_[0][: info["hash"]], final.coef_[0][info["hash"]:] * ALPHA


def quantise(v):
    s = np.abs(v).max() / 127 if np.abs(v).max() else 1
    s = min(s, np.quantile(np.abs(v[v != 0]), 0.9999) / 127)
    return np.clip(np.round(v / s), -127, 127).astype(np.int8), float(s)


qw, scale = quantise(w)
score = X @ (qw.astype(np.float32) * scale) + Z @ style_w + final.intercept_[0]
print("rounding changes scores by at most", np.abs(score - final.decision_function(A)).max())

# --- calibration tables: score -> share of test passages at or above it ------
grid_h = [1, .95, .9, .8, .7, .6, .5, .4, .3, .25, .2, .15, .12, .1, .08, .065, .05, .04, .03, .025, .02, .015, .01, .0075, .005, .003, .002, .001]
grid_a = [1, .995, .99, .98, .97, .96, .95, .93, .9, .85, .8, .75, .7, .6, .5, .4, .3, .2, .1, .05, .02, .01]


def table(scores, wt, grid):
    o = np.argsort(scores)
    s, cw = scores[o], np.cumsum(wt[o]) / wt.sum()
    pts = [[round(float(s[min(np.searchsorted(cw, 1 - g), len(s) - 1)]), 3), g] for g in grid]
    return [p for i, p in enumerate(pts) if i == 0 or p[0] > pts[i - 1][0]]


ok = ~np.isnan(oof)
calibration = []
lo = 0
for hi in EDGES:
    b = ok & (m.words.values >= lo) & (m.words.values < hi)
    entry = {"maxWords": hi}
    for lab, name, grid in ((0, "human", grid_h), (1, "ai", grid_a)):
        k = b & (y == lab)
        n = m[k].groupby("source").id.transform("size").values
        entry[name] = table(oof[k], 1 / n, grid)      # every source counts the same
        entry[name + "Count"] = int(k.sum())
    calibration.append(entry)
    print(hi, {a: entry[a] for a in ("humanCount", "aiCount")}, "1% cutoff", next(p for p in entry["human"] if p[1] <= .01))
    lo = hi

# --- which model family? ------------------------------------------------------
NAMES = [("openai", "ChatGPT / GPT (OpenAI)"), ("anthropic", "Claude (Anthropic)"), ("google", "Gemini / Gemma (Google)"), ("meta", "Llama (Meta)"),
         ("qwen", "Qwen (Alibaba)"), ("deepseek", "DeepSeek"), ("mistral", "Mistral"), ("xai", "Grok (xAI)")]
keys = [k for k, _ in NAMES]
fk = tr & (y == 1) & m.family.isin(keys).values & m.source.isin(["arena", "coai", "essays2026"]).values
grp = m.group.map(lambda g: int.from_bytes(str(g)[-8:].encode(), "little") % 5).values
fw = np.ones(len(m))
for f in keys:
    for s in ("arena", "coai", "essays2026"):
        k = fk & (m.family == f).values & (m.source == s).values
        if k.sum():
            fw[k] = {"arena": 1, "coai": .6, "essays2026": .8}[s] * 1000 / k.sum()


def fam_fit(mask):
    return LogisticRegression(C=6, max_iter=150).fit(A[mask], m.family[mask], sample_weight=fw[mask])


fam = fam_fit(fk & (grp != 0))
te = fk & (grp == 0)
pred = fam.predict(A[te])
print("model family on unseen prompts:", round((pred == m.family[te]).mean(), 3), "chance", round(1 / len(keys), 3))
print(pd.crosstab(m.family[te], pred))
for s in ("exam_essays", "exam2026"):
    k = (m.source == s).values & (y == 1)
    print(s, pd.crosstab(m.model[k], fam.predict(A[k])).to_string())
P = fam.predict_proba(A[te])
for t in (.3, .4, .5, .6, .7, .8, .9):
    k = P.max(1) >= t
    print("sure >=", t, "answered", round(k.mean(), 2), "right", round((pred[k] == m.family[te][k]).mean(), 3) if k.any() else "-")
    for s in ("exam_essays", "exam2026"):
        e = (m.source == s).values & (y == 1) & m.family.isin(keys).values
        pe = fam.predict_proba(A[e]); ke = pe.max(1) >= t
        if ke.any():
            print("     ", s, "answered", round(ke.mean(), 2), "right", round((fam.classes_[pe.argmax(1)][ke] == m.family[e][ke]).mean(), 3))

# --- write --------------------------------------------------------------------
fams, fq, fs, fi, fst = [], [], [], [], []
for k, name in NAMES:
    i = list(fam.classes_).index(k)
    q, s = quantise(fam.coef_[i][: info["hash"]])
    fams.append({"id": k, "name": name}); fq.append(q); fs.append(s)
    fi.append(float(fam.intercept_[i])); fst.append([round(float(v) * ALPHA, 5) for v in fam.coef_[i][info["hash"]:]])
rng = {}
hk = tr & (y == 0)
n = m[hk].groupby("source").id.transform("size").values
for i, name in enumerate(info["style"]):
    v = S[hk, i]; o = np.argsort(v); cw = np.cumsum((1 / n)[o]); cw /= cw[-1]
    rng[name] = {p: round(float(v[o][np.searchsorted(cw, q)]), 3) for p, q in (("p10", .1), ("p90", .9))}
model = dict(version=1, scale=scale, intercept=float(final.intercept_[0]), styleMean=[round(float(v), 5) for v in mu], styleSd=[round(float(v), 5) for v in sd],
             styleWeights=[round(float(v), 5) for v in style_w], styleRange=rng, calibration=calibration, families=fams, familyScale=fs, familyIntercept=fi,
             familyStyle=fst, familyTemperature=1.0, familyMinP=0.6)
(OUT / "model.json").write_text(json.dumps(model, separators=(",", ":")))
(OUT / "model.bin").write_bytes(b"".join(q.tobytes() for q in [qw] + fq))
print("model.bin", (OUT / "model.bin").stat().st_size, "model.json", (OUT / "model.json").stat().st_size)
