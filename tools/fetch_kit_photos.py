# -*- coding: utf-8 -*-
"""2026-27 유니폼 사진 후보 수집 (개발용, 배포물 아님).

출처: Footy Headlines의 "Premier League Kits" 모음 페이지 -> 팀별 Home/Away/Third 글 -> 글 안의 이미지.
이 스크립트는 후보만 tools/source/kit_candidates/ 에 받고 팀별 비교 페이지(<팀id>.html)를 만든다.
어느 이미지가 앞면/뒷면인지는 사람이(또는 눈으로 확인한 뒤) tools/source/kit_picks.json에 적고,
tools/apply_kit_picks.py가 그 선택만 assets/kits/ 에 복사한다. 자동으로 앞/뒤를 추측하지 않는다.

실행:  python -X utf8 -I tools/fetch_kit_photos.py [팀id ...]     (팀id를 생략하면 20팀 모두)
"""
import hashlib
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "tools" / "source" / "kit_candidates"
CACHE = Path(__import__("tempfile").gettempdir()) / "kc_photo_cache"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"}
HUB = "https://www.footyheadlines.com/Premier%20League-kits/"
BASE = "https://www.footyheadlines.com"
MAX_IMG = 10

# 모음 페이지의 팀 이름 -> 팀 id (맞지 않는 이름은 보고만 한다)
TEAM_IDS = {
    "arsenal": "arsenal", "aston villa": "aston-villa", "bournemouth": "bournemouth", "brentford": "brentford", "brentford fc": "brentford",
    "brighton": "brighton-and-hove-albion", "chelsea": "chelsea", "coventry": "coventry-city", "coventry city": "coventry-city",
    "crystal palace": "crystal-palace", "everton": "everton", "fulham": "fulham", "hull": "hull-city", "hull city": "hull-city",
    "ipswich": "ipswich-town", "ipswich town": "ipswich-town", "leeds": "leeds-united", "leeds united": "leeds-united",
    "liverpool": "liverpool", "man city": "manchester-city", "manchester city": "manchester-city",
    "man utd": "manchester-united", "man united": "manchester-united", "manchester united": "manchester-united",
    "newcastle": "newcastle-united", "newcastle united": "newcastle-united", "nottingham forest": "nottingham-forest",
    "nott'm forest": "nottingham-forest", "forest": "nottingham-forest", "sunderland": "sunderland",
    "tottenham": "tottenham-hotspur", "spurs": "tottenham-hotspur", "tottenham hotspur": "tottenham-hotspur",
}


def get(url, binary=False, sleep=0.6):
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / hashlib.sha1(url.encode()).hexdigest()
    if f.exists():
        d = f.read_bytes()
        return d if binary else d.decode("utf-8", "replace")
    time.sleep(sleep)
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=40) as r:
        d = r.read()
    f.write_bytes(d)
    return d if binary else d.decode("utf-8", "replace")


def hub_links():
    """{팀id: {home|away|third: 글 주소}}"""
    html = get(HUB)
    out, bad = {}, []
    for block in html.split('<div class="league-table__team">')[1:]:
        m = re.search(r'<span class="team-name">([^<]+)</span>', block)
        if not m:
            continue
        name = m.group(1).strip()
        tid = TEAM_IDS.get(name.lower())
        links = {}
        for href, label in re.findall(r'<a href="([^"]+)">\s*(Home|Away|Third)\s*</a>', block):
            links[label.lower()] = href if href.startswith("http") else BASE + href
        if not tid:
            bad.append(name)
            continue
        # 모음 페이지에는 시즌이 다른 표가 여러 벌 있다. 주소에 26-27이 들어 있는 것만 쓰고, 없으면 비워 둔다.
        for kind, url in links.items():
            if re.search(r"26-27", url):
                out.setdefault(tid, {})[kind] = url
        out.setdefault(tid, {})
    return out, bad


def post_images(url):
    """글 본문 쪽 이미지 주소 목록 (중복 제거, 앞에서부터 MAX_IMG개). 광고·로고·관련글 이미지는 걸러낸다."""
    html = get(url)
    i = html.find("<h1")
    body = html[i:i + 150000] if i >= 0 else html[:150000]
    # 댓글 영역부터는 다른 글·광고이므로 잘라낸다
    for stop in ('id="comments', "related-posts", "post-item-related"):
        j = body.find(stop, 3000)
        if j > 0:
            body = body[:j]
    urls = []
    for tag in re.findall(r"<img\b[^>]*>", body):
        if re.search(r'class="[^"]*(author|inpost-link)', tag):
            continue
        m = re.search(r'data-src="([^"]+)"', tag) or re.search(r'\ssrc="([^"]+)"', tag)
        if not m:
            continue
        u = m.group(1).replace("&amp;", "&")
        if u.startswith("data:") or re.search(r"logos?[/._-]|jerseybird|favicon|icon|avatar|kb_logo|blank|google|current(_2)?\.jpg", u):
            continue
        if not re.search(r"\.(?:jpg|jpeg|png|webp)(?:\?|$)", u, re.I):
            continue
        if u.startswith("/"):
            u = BASE + u
        key = re.sub(r"[?].*$", "", re.sub(r"/(s\d+|w\d+-h\d+)(-[a-z0-9]+)?/", "/", u))
        if all(key != re.sub(r"[?].*$", "", re.sub(r"/(s\d+|w\d+-h\d+)(-[a-z0-9]+)?/", "/", x)) for x in urls):
            urls.append(u)
    if not urls:
        # 예전 형식 글(Blogger): 본문에 https:// 주소가 그대로 들어 있다
        seg = html[i:i + 60000] if i >= 0 else html[:60000]
        for u in re.findall(r'https?://[^"\'\s<>]+\.(?:jpg|jpeg|png|webp)', seg):
            if re.search(r"logos?[/._-]|jerseybird|favicon|icon|avatar|kb_logo|current(_2)?\.jpg|blank", u):
                continue
            key = re.sub(r"/(s\d+|w\d+-h\d+)(-[a-z0-9]+)?/", "/", u)
            if all(key != re.sub(r"/(s\d+|w\d+-h\d+)(-[a-z0-9]+)?/", "/", x) for x in urls):
                urls.append(u)
    return urls[:MAX_IMG]


def post_title(url):
    m = re.search(r"<title>([^<]+)</title>", get(url))
    return re.sub(r"\s*-\s*Footy Headlines.*$", "", m.group(1)).replace("&amp;", "&").replace("&#039;", "'").strip() if m else ""


def sized(u):
    """Blogger 이미지는 가로 700px 정도로, 사이트 자체 이미지(/static/img/post/…)는 ?s=800으로 받는다."""
    if "/static/img/post/" in u:
        return re.sub(r"[?].*$", "", u) + "?s=800"
    return re.sub(r"/(s\d+|w\d+-h\d+)(-[a-z0-9]+)?/([^/]+)$", r"/s700/\3", u)


def main():
    only = [a for a in sys.argv[1:] if not a.startswith("-")]
    links, bad = hub_links()
    if bad:
        print("팀 id를 맞추지 못한 모음 페이지 팀 이름:", bad)
    ids = only or sorted(links)
    OUT.mkdir(parents=True, exist_ok=True)
    report = []
    for tid in ids:
        if tid not in links:
            print(tid, ": 모음 페이지에 없음")
            report.append((tid, "*", "모음 페이지에 팀이 없음"))
            continue
        d = OUT / tid
        d.mkdir(parents=True, exist_ok=True)
        rows, seen_post, meta = [], {}, {}
        for kind in ("home", "away", "third"):
            url = links[tid].get(kind)
            if not url:
                report.append((tid, kind, "모음 페이지에 글 주소가 없음"))
                continue
            if url in seen_post:           # 한 글에 세 종류가 같이 있는 경우
                rows.append((kind, url, seen_post[url], True))
                meta[kind] = {"url": url, "title": post_title(url), "files": [], "shared": True}
                continue
            try:
                files = []
                for n, u in enumerate(post_images(url), 1):
                    ext = ".png" if u.lower().endswith(".png") else ".jpg"
                    fn = "%s-%02d%s" % (kind, n, ext)
                    try:
                        (d / fn).write_bytes(get(sized(u), binary=True, sleep=0.3))
                        files.append((fn, u))
                    except Exception as e:
                        print("  이미지 실패", tid, kind, n, e)
                seen_post[url] = files
                rows.append((kind, url, files, False))
                meta[kind] = {"url": url, "title": post_title(url), "files": [f for f, _ in files], "shared": False}
                if not files:
                    report.append((tid, kind, "글에서 이미지를 찾지 못함"))
            except Exception as e:
                report.append((tid, kind, "글을 열지 못함: %s" % e))
                print("  글 실패", tid, kind, e)
        # 비교 페이지: 이미지마다 번호를 붙여서 눈으로 고른다
        h = ['<meta charset="utf-8"><title>%s</title><style>body{font:14px Arial;margin:8px}h2{margin:10px 0 2px}'
             '.r{display:flex;flex-wrap:wrap;gap:6px}figure{margin:0;width:170px}img{width:170px;height:170px;object-fit:contain;'
             'background:#f4f4f4;border:1px solid #ccc}figcaption{font-weight:bold}</style><h1>%s</h1>' % (tid, tid)]
        for kind, url, files, shared in rows:
            h.append("<h2>%s %s</h2><div class='r'>" % (kind, "(위 글과 같은 글)" if shared else url.replace(BASE, "")))
            if not shared:
                for fn, u in files:
                    h.append("<figure><img src='%s/%s'><figcaption>%s</figcaption></figure>" % (tid, fn, fn[:-4]))
            h.append("</div>")
        (OUT / (tid + ".html")).write_text("".join(h), encoding="utf-8")
        (d / "_meta.json").write_text(__import__("json").dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
        print("%-26s 글 %d개, 후보 이미지 %d장" % (tid, len(seen_post), sum(len(v) for v in seen_post.values())), flush=True)
    for r in report:
        print("보고:", r)


if __name__ == "__main__":
    main()
