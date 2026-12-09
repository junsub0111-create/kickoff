"""팀별 공식 인스타그램 계정을 위키데이터(P2003, CC0)에서 받아 data/epl/team_links.js로 저장한다.
개발 중 1회 실행용(배포물에는 결과 파일만 들어간다). 키 불필요.
- 위키백과 영어 문서 제목 → 위키데이터 항목 → P2003(Instagram username)
- 값이 여러 개면 '선호(preferred)' 순위를 고르고, 그래도 여럿이면 첫 번째. 못 찾은 팀은 비워 둔다(지어내지 않는다).
사용: python -X utf8 -I tools/fetch_team_links.py
"""
import json
import time
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EPL = ROOT / "data" / "epl"
OUT = EPL / "team_links.js"
UA = "kickoff-calendar-data-bot/1.0 (https://github.com/junsub0111-create/kickoff)"

# 우리 팀 id → 영어 위키백과 문서 제목
WIKI = {
    "arsenal": "Arsenal F.C.", "aston-villa": "Aston Villa F.C.", "bournemouth": "AFC Bournemouth",
    "brentford": "Brentford F.C.", "brighton-and-hove-albion": "Brighton & Hove Albion F.C.",
    "chelsea": "Chelsea F.C.", "coventry-city": "Coventry City F.C.", "crystal-palace": "Crystal Palace F.C.",
    "everton": "Everton F.C.", "fulham": "Fulham F.C.", "hull-city": "Hull City A.F.C.",
    "ipswich-town": "Ipswich Town F.C.", "leeds-united": "Leeds United F.C.", "liverpool": "Liverpool F.C.",
    "manchester-city": "Manchester City F.C.", "manchester-united": "Manchester United F.C.",
    "newcastle-united": "Newcastle United F.C.", "nottingham-forest": "Nottingham Forest F.C.",
    "sunderland": "Sunderland A.F.C.", "tottenham-hotspur": "Tottenham Hotspur F.C.",
}


def get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def main():
    titles = list(WIKI.values())
    q = urllib.parse.urlencode({"action": "query", "format": "json", "redirects": 1, "prop": "pageprops",
                                "ppprop": "wikibase_item", "titles": "|".join(titles)})
    res = get_json("https://en.wikipedia.org/w/api.php?" + q)["query"]
    redir = {r["from"]: r["to"] for r in res.get("redirects", [])}
    norm = {n["from"]: n["to"] for n in res.get("normalized", [])}
    qid_by_title = {p["title"]: p.get("pageprops", {}).get("wikibase_item") for p in res["pages"].values()}
    qids = {}
    for tid, t in WIKI.items():
        t2 = redir.get(norm.get(t, t), norm.get(t, t))
        qids[tid] = qid_by_title.get(t2)
    time.sleep(1)
    ids = [q for q in qids.values() if q]
    ents = get_json("https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode(
        {"action": "wbgetentities", "format": "json", "props": "claims", "ids": "|".join(ids)}))["entities"]
    out = {}
    for tid, qid in qids.items():
        claims = (ents.get(qid) or {}).get("claims", {}).get("P2003", []) if qid else []
        claims = [c for c in claims if c["rank"] != "deprecated" and c["mainsnak"].get("datavalue")]
        pref = [c for c in claims if c["rank"] == "preferred"] or claims
        if pref:
            out[tid] = {"instagram": pref[0]["mainsnak"]["datavalue"]["value"]}
        print("%-26s %-10s %s" % (tid, qid, out.get(tid, {}).get("instagram", "(없음)")))
    body = ("// 자동 생성 파일 (tools/fetch_team_links.py). 팀별 공식 인스타그램 계정 이름.\n"
            "// 출처: 위키데이터 P2003 (CC0), %s 확인. 화면에서는 링크로만 쓰고 불러오지 않는다.\n"
            "window.DATA = window.DATA || {};\nwindow.DATA.epl = window.DATA.epl || {};\n"
            "window.DATA.epl.teamLinks = %s;\n") % (date.today().isoformat(), json.dumps(out, ensure_ascii=False, indent=0))
    OUT.write_text(body, encoding="utf-8")
    print("팀 %d개 중 %d개 저장 → %s" % (len(WIKI), len(out), OUT.name))


if __name__ == "__main__":
    main()
