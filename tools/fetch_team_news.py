"""팀별 최신 뉴스 제목·링크·시각을 받아 data/epl/news.js로 저장한다.
- 한국 뉴스: 구글 뉴스 한국판 검색 RSS(팀 한국어 이름으로 최근 14일). 제목에 팀 이름이 들어간 기사만, 같은 제목은 하나만.
- 해외 뉴스: BBC Sport 팀 RSS.
자동 갱신(GitHub Actions)과 개발 중에만 실행한다. 앱은 이 파일을 읽어 제목과 기사 링크만 보여 주고, 외부에서 아무것도 불러오지 않는다.
- 팀당 한국 뉴스 최대 8개 + 해외 뉴스 8개. 제목은 고치지 않고 그대로 쓴다(언론사 표기, 기사로 가는 링크).
- 한 팀의 한쪽 수집이 실패해도 그쪽의 예전 뉴스를 유지하고 계속한다.
사용: python -X utf8 -I tools/fetch_team_news.py
"""
import email.utils
import json
import re
import time
import urllib.parse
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
KO_FEED = "https://news.google.com/rss/search?"
# 한국 기사에서 팀을 부르는 이름들 (첫 번째가 검색어 기본). 팀 이름(teams.js)도 함께 쓴다.
KO_ALIAS = {
    "manchester-city": ["맨시티", "맨체스터 시티"],
    "manchester-united": ["맨유", "맨체스터 유나이티드"],
    "aston-villa": ["애스턴 빌라", "아스톤 빌라"],
    "crystal-palace": ["크리스털 팰리스", "팰리스"],
    "nottingham-forest": ["노팅엄 포레스트", "노팅엄"],
    "brentford": ["브렌트퍼드", "브렌트포드"],
    "hull-city": ["헐 시티", "헐시티"],
    "leeds-united": ["리즈 유나이티드", "리즈"],
    "coventry-city": ["코번트리", "코벤트리"],
    "ipswich-town": ["입스위치"],
    "tottenham-hotspur": ["토트넘"],
    "newcastle-united": ["뉴캐슬"],
}
# 다른 뜻으로도 흔히 쓰는 이름('리즈 시절', 'IVE 리즈' 등). 이 이름으로만 걸린 기사는 더 확실한 축구 낱말
# (KO_FOOT_STRONG)이나 다른 EPL 팀 이름이 있어야 받고, 다른 팀 기사의 근거로도 쓰지 않는다.
KO_WEAK = {"리즈", "팰리스", "노팅엄", "헐시티"}
KO_FOOT_STRONG = re.compile(r"EPL|프리미어\s?리그|FA컵|감독|[0-9]\s?[-–:]\s?[0-9]|[0-9]골|결승골|동점골|멀티골|무승부|승리|패배|원정|더비")
# 같은 이름의 다른 사람·분야 기사 빼기(예: 코번트리 IOC 위원장)
KO_NOT = re.compile(r"IOC|위원장|올림픽")
# 언론사: 이름에 한글이 있거나 아래 한국 언론사만 받는다(해외 사이트의 자동 번역 기사를 빼려고).
KO_SRC_EN = ("SPOTV", "JTBC", "OSEN", "MHN", "STN", "TSN", "KBS", "MBC", "SBS", "YTN", "MBN", "Xports")
KO_SKIP_SRC = ("懂球帝", "AllFootball", "All Football", "티스토리", "블로그", "브런치", "카페")  # 자동 번역·개인 글 제외
# 축구 기사인지 가늠하는 낱말. 제목에 이 중 하나나 다른 EPL 팀 이름이 있어야 한다('선덜랜드 공장' 같은 기사 빼기).
KO_FOOT = re.compile(r"EPL|프리미어\s?리그|PL|FA컵|카라바오|챔피언스\s?리그|유로파|컨퍼런스|감독|이적|영입|임대|득점|[0-9]골|골[^프]|"
                     r"무승부|승리|패배|[0-9]\s?[-–:]\s?[0-9]|경기|원정|라운드|더비|선수|주장|부상|복귀|강등|승격|순위|시즌|선발|데뷔")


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
        items.append({"t": title, "u": link, "utc": utc, "s": "BBC Sport", "l": "en"})
    items.sort(key=lambda x: x["utc"], reverse=True)
    return items[:PER_TEAM]


def ko_keywords(team):
    words = KO_ALIAS.get(team["id"], []) + [team["name"]]
    return list(dict.fromkeys(words))


def has_word(title, w):
    # '리즈'가 '시리즈' 안에서 걸리지 않게, 앞 글자가 한글이면 다른 낱말로 본다
    return re.search(r"(?<![가-힣])" + re.escape(w), title) is not None


def ko_match(title, words, others):
    hit = [w for w in words if has_word(title, w)]
    if not hit:
        return False
    if KO_NOT.search(title):
        return False
    if any(has_word(title, o) for o in others):  # 다른 EPL 팀도 나오면 축구 기사
        return True
    if all(w in KO_WEAK for w in hit):
        return KO_FOOT_STRONG.search(title) is not None
    return KO_FOOT.search(title) is not None


def korean_src(src):
    if any(k in src for k in KO_SKIP_SRC):
        return False
    return bool(re.search(r"[가-힣]", src)) or any(src.upper().startswith(k) for k in KO_SRC_EN)


def fetch_ko(team, others):
    words = ko_keywords(team)
    q = "(" + " OR ".join('"%s"' % w for w in words) + ") when:14d"
    url = KO_FEED + urllib.parse.urlencode({"q": q, "hl": "ko", "gl": "KR", "ceid": "KR:ko"})
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        root = ET.fromstring(r.read())
    items, seen = [], set()
    for it in root.iter("item"):
        src = (it.findtext("source") or "").strip()
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        if not src or not link.startswith("https://news.google.com/") or not korean_src(src):
            continue
        if title.endswith(" - " + src):  # 구글 뉴스가 붙인 ' - 언론사' 꼬리 떼기
            title = title[: -len(" - " + src)].strip()
        if not re.search(r"[가-힣]", title) or not ko_match(title, words, others):
            continue
        key = re.sub(r"\W", "", title)
        if key in seen:
            continue
        seen.add(key)
        try:
            utc = email.utils.parsedate_to_datetime(it.findtext("pubDate")).strftime("%Y-%m-%dT%H:%M:%SZ")
        except (TypeError, ValueError):
            utc = ""
        items.append({"t": title, "u": link, "utc": utc, "s": src, "l": "ko"})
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
        others = [w for u in teams if u["id"] != t["id"] for w in ko_keywords(u) if w not in KO_WEAK]
        prev = old.get(t["id"], [])
        res = {}
        for lang, job in (("ko", lambda: fetch_ko(t, others)), ("en", lambda: fetch(SLUG.get(t["id"], t["id"])))):
            try:
                res[lang] = job()
                ok += 1
            except Exception as e:  # 한쪽 실패는 그쪽 예전 뉴스를 유지
                res[lang] = [n for n in prev if n.get("l", "en") == lang]
                print("%-26s %s 실패(%s), 예전 뉴스 유지" % (t["id"], lang, e.__class__.__name__))
            time.sleep(1)
        out[t["id"]] = res["ko"] + res["en"]  # 한국 뉴스가 먼저
        print("%-26s 한국 %d개 · 해외 %d개" % (t["id"], len(res["ko"]), len(res["en"])))
    if out == old:
        print("바뀐 뉴스가 없어요.")
        return
    body = ("// 자동 생성 파일 (tools/fetch_team_news.py). 팀별 최신 뉴스 {팀id: [{t 제목, u 기사 주소, utc 시각, s 언론사, l ko|en}]} (한국 뉴스가 먼저).\n"
            "// 출처: 한국 뉴스는 구글 뉴스 검색 RSS(각 언론사 기사), 해외 뉴스는 BBC Sport 팀별 RSS. 제목은 원문 그대로, 기사는 링크로만 연결한다.\n"
            "window.DATA = window.DATA || {};\nwindow.DATA.epl = window.DATA.epl || {};\n"
            "window.DATA.epl.news = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n")
    OUT.write_text(body, encoding="utf-8")
    print("팀 %d개 × 2곳 중 %d번 받음 → %s" % (len(teams), ok, OUT.name))


if __name__ == "__main__":
    main()
