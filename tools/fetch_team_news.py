"""팀별 최신 뉴스 제목·링크·시각을 BBC Sport 팀 RSS에서 받아 data/epl/news.js로 저장한다.
자동 갱신(GitHub Actions)과 개발 중에만 실행한다. 앱은 이 파일을 읽어 제목과 기사 링크만 보여 주고, BBC에서 아무것도 불러오지 않는다.
- 팀당 최근 8개. 제목은 고치지 않고 그대로 쓴다(출처 BBC Sport 표기, 기사로 가는 링크).
- 한 팀이 실패해도 그 팀의 예전 뉴스를 유지하고 계속한다.
사용: python -X utf8 -I tools/fetch_team_news.py
"""
import email.utils
import json
import re
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EPL = ROOT / "data" / "epl"
OUT = EPL / "news.js"
UA = "kickoff-calendar-data-bot/1.0 (https://github.com/junsub0111-create/kickoff)"
FEED = "https://feeds.bbci.co.uk/sport/football/teams/%s/rss.xml"
PER_TEAM = 8
SLUG = {"bournemouth": "afc-bournemouth"}  # BBC 주소가 우리 id와 다른 팀


def load_js(path, var):
    s = path.read_text(encoding="utf-8")
    i = s.index("=", s.index(var)) + 1
    return json.loads(s[i:].strip().rstrip(";"))


def fetch(slug):
    req = urllib.request.Request(FEED % slug, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        root = ET.fromstring(r.read())
    items = []
    for it in root.iter("item"):
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        pub = it.findtext("pubDate")
        if not title or not link.startswith("https://www.bbc."):
            continue
        link = re.sub(r"\?at_medium=RSS.*$", "", link)
        try:
            utc = email.utils.parsedate_to_datetime(pub).strftime("%Y-%m-%dT%H:%M:%SZ")
        except (TypeError, ValueError):
            utc = ""
        items.append({"t": title, "u": link, "utc": utc})
    items.sort(key=lambda x: x["utc"], reverse=True)
    return items[:PER_TEAM]


def main():
    teams = [t for t in load_js(EPL / "teams.js", "window.DATA.epl.teams") if t.get("current")]
    try:
        old = load_js(OUT, "window.DATA.epl.news") if OUT.exists() else {}
    except (ValueError, KeyError):
        old = {}
    out, ok = {}, 0
    for t in teams:
        slug = SLUG.get(t["id"], t["id"])
        try:
            out[t["id"]] = fetch(slug)
            ok += 1
            print("%-26s %d개" % (t["id"], len(out[t["id"]])))
        except Exception as e:  # 한 팀 실패는 예전 것을 유지
            out[t["id"]] = old.get(t["id"], [])
            print("%-26s 실패(%s), 예전 뉴스 유지" % (t["id"], e.__class__.__name__))
        time.sleep(1)
    if out == old:
        print("바뀐 뉴스가 없어요.")
        return
    body = ("// 자동 생성 파일 (tools/fetch_team_news.py). 팀별 최신 뉴스 {팀id: [{t 제목, u 기사 주소, utc 시각}]}.\n"
            "// 출처: BBC Sport 팀별 RSS. 제목은 원문 그대로, 기사는 링크로만 연결한다.\n"
            "window.DATA = window.DATA || {};\nwindow.DATA.epl = window.DATA.epl || {};\n"
            "window.DATA.epl.news = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n")
    OUT.write_text(body, encoding="utf-8")
    print("팀 %d개 중 %d개 받음 → %s" % (len(teams), ok, OUT.name))


if __name__ == "__main__":
    main()
