"""Cross-checks: how well does the detector do on sources and models it never saw?"""
import json, sys
from pathlib import Path
import numpy as np, pandas as pd, scipy.sparse as sp
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
F=Path(sys.argv[1])
def load():
    info=json.load(open(F/'info.json')); n=info['rows']
    ptr=np.fromfile(F/'ptr.u32',np.uint32).astype(np.int64); idx=np.fromfile(F/'idx.u32',np.uint32).astype(np.int32); val=np.fromfile(F/'val.f32',np.float32)
    X=sp.csr_matrix((val,idx,ptr),shape=(n,info['hash'])); X.sort_indices()
    S=np.fromfile(F/'style.f32',np.float32).reshape(n,-1)
    m=pd.DataFrame(json.loads(l) for l in open(F/'meta.jsonl',encoding='utf8'))
    return X,S,m,info
def weights(m):
    w=np.ones(len(m))
    g=m.groupby(['source','domain','label']).id.transform('size').values
    w=1/np.sqrt(g)                         # large groups count for more, but not in proportion
    for lab in (0,1):
        k=(m.label==lab).values; w[k]*=len(m)/2/w[k].sum()
    # inside a genre that has both classes, give both the same total weight
    for _,ix in m.groupby(['source','domain']).indices.items():
        y=m.label.values[ix]
        if 0<y.mean()<1:
            t=w[ix].sum()/2
            for lab in (0,1): w[ix[y==lab]]*=t/w[ix[y==lab]].sum()
    for lab in (0,1):
        k=(m.label==lab).values; w[k]*=len(m)/2/w[k].sum()
    return w
def tpr(y,s,f=0.01):
    t=np.quantile(s[y==0],1-f); return (s[y==1]>t).mean()
if __name__=='__main__':
    X,S,m,info=load(); print(m.groupby(['role','source','label']).size().to_string())
    tr=(m.role=='train').values; mu,sd=S[tr].mean(0),S[tr].std(0)+1e-6
    Z=np.clip((S-mu)/sd,-4,4)
    for alpha in (0.05,0.12):
      for C in (4,):
        A=sp.hstack([X,sp.csr_matrix(Z*alpha)]).tocsr() if alpha else X
        for hold in sorted(m[tr].source.unique()):
            te=tr&(m.source==hold).values; fit=tr&~te
            if m[te].label.nunique()<2: continue
            c=LogisticRegression(C=C,max_iter=120).fit(A[fit],m.label[fit],sample_weight=weights(m[fit].reset_index(drop=True)))
            s=c.decision_function(A[te]); y=m.label[te].values
            print(f'alpha {alpha} C {C} hold {hold:10s} auc {roc_auc_score(y,s):.3f} tpr1 {tpr(y,s):.2f} tpr5 {tpr(y,s,.05):.2f}',flush=True)
        c=LogisticRegression(C=C,max_iter=120).fit(A[tr],m.label[tr],sample_weight=weights(m[tr].reset_index(drop=True)))
        s=c.decision_function(A); ex=(m.source=='exam2026').values; y=m.label.values
        print('EXAM2026 auc %.3f tpr1 %.2f tpr5 %.2f'%(roc_auc_score(y[ex],s[ex]),tpr(y[ex],s[ex]),tpr(y[ex],s[ex],.05)))
        print(pd.Series(s[ex&(y==1)]).groupby(m.model[ex&(y==1)].values).mean().round(2).to_dict(),'human q50,q95,q99',np.quantile(s[ex&(y==0)],[.5,.95,.99]).round(2))
        k=ex&0>0|(m.source=='exam_essays').values; print(pd.Series(s[k]).groupby(m.model[k].values).median().round(2).to_dict())
        for src in m.source[m.role=='exam'].unique():
            k=(m.source==src).values; print('   ',src,len(s[k]),'frac>0',(s[k]>0).mean().round(3),'median',np.median(s[k]).round(2))
