# -*- coding: utf-8 -*-
"""받아 둔 후보 이미지 중 종류별 앞 N장만 모아 한 페이지로 보여주는 검증 페이지를 만든다 (개발용).
    python -X utf8 -I tools/make_kit_check_page.py 팀id [팀id ...]   ->  tools/source/kit_candidates/_check.html
"""
import sys
from pathlib import Path

D = Path(__file__).resolve().parent.parent / "tools" / "source" / "kit_candidates"
N = 4
teams = sys.argv[1:]
h = ['<meta charset="utf-8"><style>body{font:13px Arial;margin:6px}h2{margin:8px 0 2px;font-size:15px}'
     '.r{display:flex;gap:4px;margin-bottom:2px}figure{margin:0}img{width:150px;height:150px;object-fit:contain;'
     'background:#f4f4f4;border:1px solid #bbb;display:block}figcaption{font-weight:bold}</style>']
for t in teams:
    for kind in ("home", "away", "third"):
        files = sorted((D / t).glob(kind + "-*.*"))[:N]
        h.append("<h2>%s / %s</h2><div class='r'>" % (t, kind))
        if not files:
            h.append("<i>(이 종류의 후보 없음: 같은 글을 쓰거나 글이 없음)</i>")
        for f in files:
            h.append("<figure><img src='%s/%s'><figcaption>%s</figcaption></figure>" % (t, f.name, f.stem))
        h.append("</div>")
(D / "_check.html").write_text("".join(h), encoding="utf-8")
print("만들었어요:", D / "_check.html")
