# -*- coding: utf-8 -*-
"""팀별 시즌 유니폼 색상 수집 스크립트 (개발 중 실행, 배포물에 포함되지 않음).

출처
- 위키백과(영어) 팀 시즌 문서의 {{football kit}} 템플릿: body / leftarm / rightarm / shorts / socks 색상 코드
  (텍스트는 CC BY-SA 4.0)
- 같은 템플릿이 가리키는 Wikimedia Commons 패턴 이미지("Kit body_….png", 38x59 픽셀, CC BY-SA 4.0):
  줄무늬 같은 무늬 종류와 무늬 색을 픽셀 배열로 판별한다. 구단 공식 이미지는 쓰지 않는다.

실행:  python -X utf8 -I tools/fetch_kits.py
결과:  data/epl/kits.js, tools/source/kits_report.md (못 구한 칸 목록)

원칙
- 구하지 못했거나 판별이 확실하지 않은 값은 임의로 채우지 않고 비워 둔다(null).
- 칼라 색은 위키백과 템플릿에 없고 패턴 이미지에서도 신뢰할 수 있게 읽히지 않아 비워 둔다.
- 받은 문서·이미지는 임시 폴더에 캐시해 같은 요청을 반복하지 않는다. 요청 사이에 쉰다.
"""
import gzip
import hashlib
import json
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pngmini  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "epl" / "kits.js"
REPORT = ROOT / "tools" / "source" / "kits_report.md"
CACHE = Path(tempfile.gettempdir()) / "kc_kit_cache"
UA = {"User-Agent": "KickoffCalendarSchoolProject/1.0 (student project; kit colors; contact: school project)",
      "Accept-Encoding": "gzip"}
SLEEP = 1.0

SEASONS = ["2026-27"]   # 사용자 결정(2026-11-27): 현재 시즌만 쓴다
KINDS = ["home", "away", "third"]
# 팀 id -> 위키백과 시즌 문서 제목에 쓰는 팀 이름 후보 (앞에서부터 시도, 리다이렉트는 따라간다)
NAMES = {
    "arsenal": ["Arsenal F.C."],
    "aston-villa": ["Aston Villa F.C."],
    "bournemouth": ["AFC Bournemouth", "A.F.C. Bournemouth"],
    "brentford": ["Brentford F.C."],
    "brighton-and-hove-albion": ["Brighton & Hove Albion F.C."],
    "chelsea": ["Chelsea F.C."],
    "coventry-city": ["Coventry City F.C."],
    "crystal-palace": ["Crystal Palace F.C."],
    "everton": ["Everton F.C."],
    "fulham": ["Fulham F.C."],
    "hull-city": ["Hull City A.F.C.", "Hull City AFC"],
    "ipswich-town": ["Ipswich Town F.C."],
    "leeds-united": ["Leeds United F.C."],
    "liverpool": ["Liverpool F.C."],
    "manchester-city": ["Manchester City F.C."],
    "manchester-united": ["Manchester United F.C."],
    "newcastle-united": ["Newcastle United F.C."],
    "nottingham-forest": ["Nottingham Forest F.C."],
    "sunderland": ["Sunderland A.F.C.", "Sunderland AFC"],
    "tottenham-hotspur": ["Tottenham Hotspur F.C."],
}


# ---------- 내려받기 (캐시, gzip, 재시도) ----------
def http(url, binary=False):
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / hashlib.sha1(url.encode()).hexdigest()
    if f.exists():
        d = f.read_bytes()
        return d if binary else d.decode("utf-8")
    last = None
    for attempt in range(6):
        try:
            # 문서 본문은 천천히, 작은 이미지·조회 요청은 조금 빠르게 (모두 요청 사이에 쉰다)
            time.sleep(SLEEP if "index.php" in url else 0.7)
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
                d = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    d = gzip.decompress(d)
            f.write_bytes(d)
            return d if binary else d.decode("utf-8")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            last = e
            if e.code == 429:  # 요청 제한: 서버가 알려 준 시간(없으면 1분씩 늘려 가며) 기다린다
                try:
                    wait = int(e.headers.get("Retry-After", ""))
                except ValueError:
                    wait = 60 * (attempt + 1)
                print("요청 제한(429): %d초 쉬었다가 다시 시도해요" % wait, flush=True)
                time.sleep(min(wait, 300))
            else:
                time.sleep(5 * (attempt + 1))
        except Exception as e:  # 연결 끊김 등
            last = e
            time.sleep(5 * (attempt + 1))
    raise RuntimeError("내려받기 실패: %s (%s)" % (url[:90], last))


def wiki_raw(title, depth=0):
    url = "https://en.wikipedia.org/w/index.php?" + urllib.parse.urlencode({"title": title, "action": "raw"})
    t = http(url)
    if t is None:
        return None
    if t.lstrip().upper().startswith("#REDIRECT") and depth < 3:
        m = re.search(r"\[\[([^\]#|]+)", t)
        return wiki_raw(m.group(1), depth + 1) if m else None
    return t


# ---------- {{football kit}} 템플릿 읽기 ----------
def templates(text):
    """text 안의 {{football kit ...}} 템플릿 본문을 차례로 돌려준다 (중첩 {{ }} 처리)."""
    for m in re.finditer(r"\{\{\s*football kit\s*(?=[\n|])", text, re.I):
        i, depth, j = m.start(), 0, m.start()
        while j < len(text) - 1:
            two = text[j:j + 2]
            if two == "{{":
                depth += 1
                j += 2
            elif two == "}}":
                depth -= 1
                j += 2
                if depth == 0:
                    break
            else:
                j += 1
        yield text[i + 2:j - 2]


def params(body):
    out, depth, cur, parts = {}, 0, "", []
    k = 0
    while k < len(body):
        two = body[k:k + 2]
        if two in ("{{", "[["):
            depth += 1
            cur += two
            k += 2
        elif two in ("}}", "]]"):
            depth -= 1
            cur += two
            k += 2
        elif body[k] == "|" and depth == 0:
            parts.append(cur)
            cur = ""
            k += 1
        else:
            cur += body[k]
            k += 1
    parts.append(cur)
    for p in parts[1:]:
        if "=" in p:
            a, b = p.split("=", 1)
            out[a.strip().lower()] = b.strip()
    return out


def kind_of(title):
    t = re.sub(r"\{\{.*?\}\}", "", title or "", flags=re.S)
    t = re.sub(r"<br\s*/?>.*", "", t, flags=re.S | re.I)
    t = re.sub(r"\[\[|\]\]", "", t).strip().lower().rstrip(".")
    m = re.fullmatch(r"(home|away|third)( kit)?", t)
    return m.group(1) if m else None


def hexcolor(v):
    v = (v or "").strip().lstrip("#").upper()
    if re.fullmatch(r"[0-9A-F]{3}", v):
        v = "".join(c * 2 for c in v)
    return "#" + v if re.fullmatch(r"[0-9A-F]{6}", v) else None


# ---------- 패턴 이미지로 무늬 판별 ----------
def dist(a, b):
    return sum((x - y) ** 2 for x, y in zip(a, b)) ** 0.5


def smooth_changes(labels, minrun=2):
    runs = []
    for l in labels:
        if runs and runs[-1][0] == l:
            runs[-1][1] += 1
        else:
            runs.append([l, 1])
    merged = []
    for l, n in runs:
        if n < minrun and merged:
            merged[-1][1] += n
        else:
            merged.append([l, n])
    out = []
    for l, n in merged:
        if out and out[-1][0] == l:
            out[-1][1] += n
        else:
            out.append([l, n])
    return len(out) - 1


def classify(px):
    """(무늬, 무늬 색 목록[큰 순서대로 불투명 대표색], 이유). 판별이 확실하지 않으면 무늬는 None."""
    X0, X1, Y0, Y1 = 4, 33, 16, 52  # 윤곽선과 목·밑단을 뺀 몸통 구간
    region = [[tuple(px[y][x][:3]) for x in range(X0, X1 + 1)] for y in range(Y0, Y1 + 1)]
    cnt = Counter(c for row in region for c in row)
    total = sum(cnt.values())
    centers = []
    for color, n in cnt.most_common():
        for c in centers:
            if dist(color, c[0]) < 100:
                c[1] += n
                break
        else:
            centers.append([color, n])
    sig = [c for c in centers if c[1] >= 0.10 * total]
    if len(sig) <= 1:
        return "solid", [max(centers, key=lambda c: c[1])[0]], ""
    cols = [c[0] for c in sig]
    lab = [[min(range(len(cols)), key=lambda i: dist(p, cols[i])) for p in row] for row in region]
    H, W = len(lab), len(lab[0])
    rc = sum(smooth_changes(lab[y]) for y in range(H)) / H
    cc = sum(smooth_changes([lab[y][x] for y in range(H)]) for x in range(W)) / W
    ordered = [c[0] for c in sorted(sig, key=lambda c: -c[1])]
    # 띠(sash) 판별: 둘째로 큰 색의 가로 중심이 위에서 아래로 기울어지는가
    minor = 1 if len(cols) >= 2 else None
    pts = []
    for y in range(H):
        xs = [x for x in range(W) if lab[y][x] == minor]
        if len(xs) >= 2:
            pts.append((y, sum(xs) / len(xs)))
    slope = 0.0
    if len(pts) >= 8:
        my = sum(p[0] for p in pts) / len(pts)
        mx = sum(p[1] for p in pts) / len(pts)
        den = sum((p[0] - my) ** 2 for p in pts)
        slope = sum((p[0] - my) * (p[1] - mx) for p in pts) / den if den else 0.0
    why = "rc=%.2f cc=%.2f slope=%.2f" % (rc, cc, slope)
    if 1.5 <= rc <= 2.8 and cc >= 0.8 and abs(slope) >= 0.35 and len(pts) >= 8:
        return "sash", ordered, why
    if rc >= 3 and cc < 1.5:
        return "stripes", ordered, why
    if cc >= 3 and rc < 1.5:
        return "hoops", ordered, why
    if 0.8 <= rc <= 1.3 and cc < 0.5:
        return "halves", ordered, why
    return None, ordered, why


_img_cache = {}
_url_cache = {}
IMG_PREFIX = {"pattern_b": "Kit body", "pattern_la": "Kit left arm", "pattern_sh": "Kit shorts", "pattern_so": "Kit socks"}


def prefetch_urls(filenames):
    """Commons에서 이미지 주소를 50개씩 묶어 조회한다."""
    todo = [f for f in dict.fromkeys(filenames) if f not in _url_cache]
    for i in range(0, len(todo), 50):
        chunk = todo[i:i + 50]
        api = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(
            {"action": "query", "titles": "|".join("File:" + f for f in chunk), "prop": "imageinfo",
             "iiprop": "url", "format": "json"})
        j = json.loads(http(api))
        # 응답 제목은 밑줄이 공백으로 정규화되어 돌아온다 ("File:Kit body x.png")
        found = {}
        for pg in j.get("query", {}).get("pages", {}).values():
            if "imageinfo" in pg:
                found[pg.get("title", "")[5:]] = pg["imageinfo"][0]["url"]
        for f in chunk:
            _url_cache[f] = found.get(f.replace("_", " "))


def image(filename):
    """Commons 패턴 이미지를 읽어 픽셀(행 목록)을 돌려준다. 없거나 읽을 수 없으면 None."""
    if filename in _img_cache:
        return _img_cache[filename]
    prefetch_urls([filename])
    url = _url_cache.get(filename)
    px = None
    if url:
        try:
            px = pngmini.decode(http(url, binary=True))[2]
        except Exception:
            px = None
    _img_cache[filename] = px
    return px


def pattern_image(filename):
    return image(filename)


def image_color(px):
    """색이 칠해진 패턴 이미지에서 배경(바깥쪽 흰색/투명)을 빼고 가장 큰 색을 읽는다. 읽을 수 없으면 None."""
    h, w = len(px), len(px[0])
    bg = [[False] * w for _ in range(h)]
    stack = [(y, x) for y in range(h) for x in (0, w - 1)] + [(y, x) for x in range(w) for y in (0, h - 1)]
    while stack:
        y, x = stack.pop()
        if y < 0 or x < 0 or y >= h or x >= w or bg[y][x]:
            continue
        r, g, b, a = px[y][x]
        if a < 40 or min(r, g, b) >= 250:
            bg[y][x] = True
            stack += [(y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)]
    cnt = Counter(tuple(px[y][x][:3]) for y in range(h) for x in range(w) if not bg[y][x] and px[y][x][3] >= 40)
    if sum(cnt.values()) < 30:
        return None
    centers = []
    for color, n in cnt.most_common():
        for c in centers:
            if dist(color, c[0]) < 100:
                c[1] += n
                break
        else:
            centers.append([color, n])
    best = max(centers, key=lambda c: c[1])
    # 흰 옷의 검은 윤곽선만 남아 읽힌 경우를 걸러낸다: 그림 면적의 8% 이상을 차지해야 색으로 인정한다
    if best[1] < 0.08 * w * h:
        return None
    r, g, b = best[0]
    return "#%02X%02X%02X" % (r, g, b)


# ---------- 문서에서 유니폼 매개변수 모으기 ----------
KEYS = ("pattern_la", "pattern_b", "pattern_ra", "pattern_sh", "pattern_so", "leftarm", "body", "rightarm", "shorts", "socks")


def infobox_kits(text):
    """문서 맨 위 인포박스의 번호 매개변수(body1, pattern_b1, ...)를 읽는다. 1=홈, 2=어웨이, 3=서드."""
    out = {1: {}, 2: {}, 3: {}}
    for m in re.finditer(r"^\|\s*([a-z_]+?)([123])\s*=\s*(.*?)\s*$", text[:40000], re.M | re.I):
        k = m.group(1).lower()
        if k in KEYS:
            out[int(m.group(2))][k] = re.sub(r"<!--.*?-->", "", m.group(3)).strip()
    return out


def kit_params(text):
    """홈/어웨이/서드별 매개변수 사전. 인포박스를 먼저 보고, 없는 종류는 {{football kit}} 템플릿으로 채운다."""
    res = {}
    ib = infobox_kits(text)
    for n, kind in ((1, "home"), (2, "away"), (3, "third")):
        if ib[n]:
            res[kind] = ib[n]
    for body in templates(text):
        p = params(body)
        k = kind_of(p.get("title"))
        if k and k not in res:
            res[k] = {key: p.get(key, "") for key in KEYS}
    return res


# ---------- 메인 ----------
def season_article(team_id, season):
    s = season.replace("-", "–")  # 문서 제목은 en dash(–)를 쓴다
    for name in NAMES[team_id]:
        t = wiki_raw("%s %s season" % (s, name))
        if t:
            return "%s %s season" % (s, name), t
    return None, None


def sponsor_of(text):
    """시즌 문서의 "'''Sponsor:''' [[…|이름]]" 줄에서 가슴 스폰서 이름만 읽는다. 없으면 None."""
    m = re.search(r"'''\s*(?:Shirt |Front |Chest )?[Ss]ponsor:?\s*'''\s*:?\s*(.+?)(?:\s*/\s*'''|\s*<br|\n|$)", text)
    if not m:
        return None
    s = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", m.group(1))
    s = re.sub(r"\{\{.*?\}\}|<[^>]+>|'''?", "", s).strip(" ,;")
    return s or None


def collect(team_id, season, log):
    title, text = season_article(team_id, season)
    if not text:
        log.append((team_id, season, "*", "위키백과 시즌 문서를 찾지 못함"))
        return None
    found = kit_params(text)
    # 이 문서에서 쓸 이미지 주소를 한꺼번에 조회한다
    names = []
    for p in found.values():
        for key, prefix in IMG_PREFIX.items():
            v = (p.get(key) or "").strip()
            if v:
                names.append(prefix + v + ".png")
    prefetch_urls(names)

    res = {"_src": title}
    for kind in KINDS:
        p = found.get(kind)
        if not p:
            log.append((team_id, season, kind, "문서에 해당 유니폼 없음"))
            continue
        derived, notes = [], []

        def img_of(key):
            v = (p.get(key) or "").strip()
            return image(IMG_PREFIX[key] + v + ".png") if v else None

        def hex_or_image(hexkey, imgkey, field):
            c = hexcolor(p.get(hexkey))
            if c:
                return c
            px = img_of(imgkey)
            c = image_color(px) if px else None
            if c:
                derived.append(field)
            return c

        # 몸통: 색상 코드가 있으면 그것, 없으면 패턴 이미지의 가장 큰 색
        body_img = img_of("pattern_b")
        pat, pcol = None, None
        cols = []
        if body_img is not None:
            pat, cols, why = classify(body_img)
            if pat is None:
                notes.append("무늬를 확실히 판별하지 못함(%s)" % why)
        elif (p.get("pattern_b") or "").strip():
            notes.append("패턴 이미지를 읽지 못함")
        else:
            pat = "solid"
        body = hexcolor(p.get("body"))
        if not body and cols:
            body = "#%02X%02X%02X" % cols[0]
            derived.append("body")
        if not body:
            log.append((team_id, season, kind, "몸통 색을 구하지 못함 (색상 코드·이미지 모두 없음)"))
            continue
        if pat not in (None, "solid"):
            base = tuple(int(body[i:i + 2], 16) for i in (1, 3, 5))
            others = [c for c in cols if dist(c, base) > 60]
            if others:
                pcol = "#%02X%02X%02X" % others[0]
            else:
                pat = None
                notes.append("무늬 색을 정하지 못함")
        left, right = hexcolor(p.get("leftarm")), hexcolor(p.get("rightarm"))
        sleeves = left or right or hex_or_image("leftarm", "pattern_la", "sleeves")
        if left and right and left != right:
            notes.append("참고: 왼팔(%s)과 오른팔(%s) 색이 달라 왼팔 색을 씀" % (left, right))
        for n in notes:
            log.append((team_id, season, kind, n))
        res[kind] = {
            "body": body, "pattern": pat, "patternColor": pcol,
            "sleeves": sleeves, "collar": None,
            "shorts": hex_or_image("shorts", "pattern_sh", "shorts"),
            "socks": hex_or_image("socks", "pattern_so", "socks"),
            "sponsor": sponsor_of(text),   # 가슴 스폰서 이름(글자). 문서에 없으면 null
        }
        if derived:
            res[kind]["derived"] = derived
    return res


def main():
    kits, log, src = {}, [], {}
    for ti, tid in enumerate(NAMES):
        kits[tid] = {}
        for season in SEASONS:
            try:
                r = collect(tid, season, log)
            except RuntimeError as e:
                print("접속 실패:", e)
                raise SystemExit("접속이 막혀서 더 진행하지 못했어요. 일부만 받은 결과는 저장하지 않았어요.")
            if r:
                src[(tid, season)] = r.pop("_src")
                kits[tid][season] = r
        print("[%d/%d] %s 완료" % (ti + 1, len(NAMES), tid), flush=True)

    now = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    body = json.dumps(kits, ensure_ascii=False, separators=(",", ":"))
    OUT.write_text(
        "// 자동 생성 파일 (tools/fetch_kits.py). 직접 고치지 마세요.\n"
        "// 출처: 위키백과 팀 시즌 문서의 {{football kit}} 색상 코드와 Wikimedia Commons 패턴 이미지(무늬 판별). CC BY-SA 4.0.\n"
        "// 구단 공식 이미지는 쓰지 않았어요. 받은 날: %s. null은 구하지 못했거나 확실하지 않은 값이에요.\n"
        "// 형식: 팀id -> 시즌 -> home|away|third -> { body, pattern(solid|stripes|hoops|halves|sash), patternColor, sleeves, collar, shorts, socks, derived }\n"
        "// derived: 위키백과에 색상 코드가 없어 패턴 이미지(배경 제외 가장 큰 색)에서 읽은 항목 목록.\n"
        "window.DATA = window.DATA || {};\nwindow.DATA.epl = window.DATA.epl || {};\n"
        "window.DATA.epl.kits = %s;\n" % (now, body), encoding="utf-8")

    # 보고서
    full_teams = []
    lines = ["# 유니폼 데이터 수집 보고 (%s)\n" % now,
             "출처 문서: 위키백과 영어판 '<시즌> <팀> season' 문서 (CC BY-SA 4.0), 무늬 판별: Wikimedia Commons 패턴 이미지 (CC BY-SA 4.0).\n"]
    for tid in NAMES:
        ok = all(s in kits[tid] and all(k in kits[tid][s] and kits[tid][s][k]["pattern"] for k in KINDS) for s in SEASONS)
        if ok:
            full_teams.append(tid)
    lines.append("## 완전한 팀 (5시즌 x 3종류 모두 있음): %d / %d\n" % (len(full_teams), len(NAMES)))
    lines.append(", ".join(full_teams) or "없음")
    lines.append("\n## 비어 있거나 확실하지 않은 칸\n")
    lines.append("| 팀 | 시즌 | 종류 | 사유 |\n|---|---|---|---|")
    for tid, s, k, why in log:
        if not why.startswith("참고"):
            lines.append("| %s | %s | %s | %s |" % (tid, s, k, why))
    lines.append("\n## 참고\n")
    for tid, s, k, why in log:
        if why.startswith("참고"):
            lines.append("- %s %s %s: %s" % (tid, s, k, why))
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n완전한 팀 %d/%d, 비어 있거나 불확실한 칸 %d개 (보고서: %s)" % (
        len(full_teams), len(NAMES), sum(1 for x in log if not x[3].startswith("참고")), REPORT))


if __name__ == "__main__":
    main()
