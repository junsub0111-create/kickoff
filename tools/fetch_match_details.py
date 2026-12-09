# -*- coding: utf-8 -*-
"""끝난 경기의 라인업·경기 기록 수집 스크립트 (개발·자동화용, 배포물에 포함되지 않음).

출처: dave.sport 프리미어리그 매치 센터 (경기별 공개 페이지, robots.txt 허용 경로).
결과: data/epl/match_details.js  (앱은 이 파일만 읽고, 실행 중 외부를 부르지 않는다)

    python -X utf8 -I tools/fetch_match_details.py          # 아직 없는 경기만
    python -X utf8 -I tools/fetch_match_details.py --all    # 끝난 경기 전부 다시

안전 규칙
- 페이지 점수가 우리 데이터 점수와 다르거나, 선발이 11명이 아니거나, 포메이션 합이 안 맞으면 그 경기는 쓰지 않는다.
- 요청 사이 1.5초 쉼, 이미 받은 경기는 다시 받지 않음(--all 제외), 이전 기록은 지우지 않음.
- 선수 이름은 우리 선수단에서 같은 팀·같은 등번호이고 성이 맞을 때만 한글 이름으로 바꾸고, 아니면 페이지 표기 그대로.
"""
import html
from itertools import permutations
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EPL = ROOT / "data" / "epl"
OUT = EPL / "match_details.js"
SEASON = "2026-27"
UA = "kickoff-student-project/1.0 (https://github.com/junsub0111-create/kickoff)"
BASE = "https://dave.sport/football/premier-league/%s/match/%s-vs-%s/"

# 우리 팀 id → dave.sport 주소에 쓰는 이름
SLUG = {
    "brighton-and-hove-albion": "brighton", "coventry-city": "coventry", "hull-city": "hull",
    "ipswich-town": "ipswich", "leeds-united": "leeds", "manchester-city": "man-city",
    "manchester-united": "man-utd", "newcastle-united": "newcastle", "tottenham-hotspur": "tottenham",
}

# 경기 기록 이름 (페이지 영어 → 앱 한국어), 이 순서로 보여 준다
STAT_KO = [
    ("Possession", "점유율"), ("Expected goals (xG)", "기대 득점(xG)"), ("Shots", "슈팅"),
    ("Shots on target", "유효 슈팅"), ("Big chances", "결정적 기회"), ("Corners", "코너킥"),
    ("Passes", "패스"), ("Pass accuracy", "패스 성공률(%)"), ("Tackles", "태클"), ("Saves", "선방"),
    ("Fouls", "파울"), ("Offsides", "오프사이드"), ("Yellow cards", "경고"), ("Red cards", "퇴장"),
]


def load_js(path, key):
    text = path.read_text(encoding="utf-8")
    return json.loads(re.search(re.escape(key) + r" = (.*);\s*$", text, re.S).group(1))


def fold(s):
    s = html.unescape(html.unescape(s))   # "O&apos;Brien"처럼 두 번 감싼 표기도 푼다
    s = s.replace("ø", "o").replace("Ø", "O").replace("ł", "l").replace("ß", "ss")
    s = unicodedata.normalize("NFKD", s)
    return "".join(c for c in s if not unicodedata.combining(c)).lower()


def text(s):
    return html.unescape(re.sub(r"<[^>]+>", "", s)).strip()


def num(s):
    s = s.replace("%", "").strip()
    try:
        return int(s)
    except ValueError:
        return float(s)


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def parse(page):
    """페이지 → (점수, {home, away: {formation, start[[no,name]], subs[[no,name,min]]}}, stats[[영문,홈,원정]])"""
    m = re.search(r'class="mh-score"[^>]*><span>(\d+)</span><i>-</i><span>(\d+)</span>', page)
    score = [int(m.group(1)), int(m.group(2))] if m else None
    sides = {}
    for side in ("home", "away"):
        a = page.find("mh-pitch__half--" + side)
        if a < 0:
            return score, None, []
        b = page.find("mh-pitch__half--away", a + 10) if side == "home" else page.find("mh-two mh-bench", a)
        block = page[a:b if b > 0 else a + 20000]
        form = re.search(r'mh-pitch__team"><b>[^<]*</b><span>([^<]*)</span>', block)
        start = []
        for row in re.findall(r'<ol class="mh-pitch__row">(.*?)</ol>', block, re.S):
            for li in re.findall(r'<li class="mh-pl">(.*?)</li>', row, re.S):
                no = re.search(r'mh-pl__no">(\d+)', li)
                nm = re.search(r'mh-pl__n">([^<]+)', li)
                off = re.search(r'title="Off ([\d+]+)', li)   # 교체돼 나간 분
                if no and nm:
                    start.append([int(no.group(1)), html.unescape(nm.group(1)).strip()] + ([off.group(1)] if off else []))
        sides[side] = {"formation": form.group(1).strip() if form else "", "start": start, "subs": []}
    bench = re.findall(r'<ol class="mh-players mh-players--subs">(.*?)</ol>', page, re.S)
    for side, blk in zip(("home", "away"), bench[:2]):
        sides[side]["_bench"] = []   # 들어간 표시가 없는 벤치 선수 (사건 목록에 교체로 나오면 subs로 옮긴다)
        for cls, li in re.findall(r'<li( class="is-on")?>(.*?)</li>', blk, re.S):
            no = re.search(r'mh-no">(\d+)', li)
            nm = re.findall(r"<span>([^<]+)</span>", li)
            on = re.search(r"mh-on\">↑([\d+]+)'", li)
            if no and nm:
                row = [int(no.group(1)), html.unescape(nm[-1]).strip(), on.group(1) if on else ""]
                sides[side]["subs" if cls else "_bench"].append(row)
    stats = []
    poss = re.search(r'mh-poss__l"><b>(\d+)%</b><span>Possession</span><b>(\d+)%</b>', page)
    if poss:
        stats.append(["Possession", int(poss.group(1)), int(poss.group(2))])
    first = page.find("mh-stats")
    seen = set()
    for v1, lab, v2 in re.findall(r'<span class="mh-st__v[^"]*">([^<]+)</span><span class="mh-st__l">([^<]+)</span><span class="mh-st__v[^"]*">([^<]+)</span>', page[first:] if first >= 0 else ""):
        lab = html.unescape(lab).strip()
        if lab in seen:
            continue  # 같은 표가 페이지에 두 번 나온다
        seen.add(lab)
        try:
            stats.append([lab, num(v1), num(v2)])
        except ValueError:
            pass
    return score, sides, stats


def base_min(m):
    return int(m.split("+")[0]) if m else None


def pair_subs(side, pos=None):
    """교체 투입 선수마다 누구 대신 들어왔는지 찾아 4번째 칸에 넣는다.
    같은 분에 나간 선발이 한 명이면 그 등번호, 같은 분에 여러 명이 바뀌어 짝을 알 수 없으면 후보 등번호 목록.
    (페이지에는 '몇 분에 나갔다/들어왔다'만 있어서, 같은 분 동시 교체는 짝을 정확히 모른다)"""
    off = {}
    for p in side["start"]:
        if len(p) > 2:
            off.setdefault(base_min(p[2]), []).append(p[0])
    on = {}
    for p in side["subs"]:
        on.setdefault(base_min(p[2]), []).append(p)
    for mnt, subs in on.items():
        cand = off.get(mnt) or off.get(mnt - 1 if mnt else None) or off.get(mnt + 1 if mnt else None) or []
        if len(cand) == 1 and len(subs) == 1:
            subs[0].append(cand[0])
        elif cand and len(cand) == len(subs):
            # 같은 분 동시 교체: 우리 선수단 포지션(GK/DF/MF/FW)이 서로 맞는 짝이 딱 한 가지면 그걸로 정한다
            fits = []
            if pos:
                for perm in permutations(cand):
                    if all(pos(p[0]) and pos(p[0]) == pos(c) for p, c in zip(subs, perm)):
                        fits.append(perm)
            for k, p in enumerate(subs):
                p.append(fits[0][k] if len(fits) == 1 else sorted(cand))


def timeline(page):
    """'Match events' 목록 → [(home|away, 분, 종류, 선수 이름, 덧붙임)]
    종류: g 골, pg 페널티 골, og 자책골(이름은 상대 팀 선수, 줄은 골이 인정된 팀 쪽), y 경고, r 퇴장, sub 교체(덧붙임 = 나간 선수)"""
    out = []
    a = page.find('<ol class="mh-tl">')
    if a < 0:
        return out
    block = page[a:page.find("</ol>", a)]
    for row in re.findall(r'<li class="mh-tl__row ([^"]*)">(.*?)</li>', block, re.S):
        cls, body = row
        side = "home" if "is-home" in cls else "away"
        mnt = re.search(r"mh-tl__min\">([\d+]+)'", body)
        who = re.search(r"<b>([^<]+)</b>", body)
        small = re.search(r"<small>([^<]+)</small>", body)
        if not (mnt and who):
            continue
        name, extra = html.unescape(who.group(1)).strip(), html.unescape(small.group(1)).strip() if small else ""
        if "is-goal" in cls:
            kind = "og" if "own goal" in extra.lower() else "pg" if "penalty" in extra.lower() else "g"
        elif "is-sub" in body:
            kind = "sub"
        elif re.search(r"mh-b--(r|yr|red)", body):
            kind = "r"
        elif "mh-b--y" in body:
            kind = "y"
        else:
            continue
        out.append((side, mnt.group(1), kind, name, extra))
    return out


def find_player(players_side, name):
    """페이지 라인업 표기("M. Kudus")와 사건 목록 전체 이름("Mohammed Kudus")을 맞춘다. 딱 한 명일 때만."""
    want = set(re.split(r"[\s.\-]+", fold(name)))
    hits = []
    for p in players_side:
        toks = [t for t in re.split(r"[\s.\-]+", fold(p[1])) if len(t) > 1]
        if toks and all(t in want for t in toks):
            hits.append(p)
    if len(hits) != 1:
        last = fold(name).split()[-1] if name.strip() else ""
        hits = [p for p in players_side if fold(p[1]).replace(".", " ").split() and fold(p[1]).replace(".", " ").split()[-1] == last]
    return hits[0] if len(hits) == 1 else None


def attach_events(sides, events):
    """사건을 선수에게 붙인다: side["ev"] = {등번호: [[종류, 분], ...]}, 교체는 나간 선발 등번호를 확정한다.
    반드시 한글 이름으로 바꾸기 전에(페이지 표기 그대로일 때) 부른다."""
    for s in ("home", "away"):
        sides[s].setdefault("ev", {})
    # 교체를 먼저 처리해야 벤치에서 옮겨 온 선수의 골·경고도 찾을 수 있다
    for side, mnt, kind, name, extra in sorted(events, key=lambda e: e[2] != "sub"):
        other = "away" if side == "home" else "home"
        if kind == "og":
            p = find_player(sides[other]["start"] + sides[other]["subs"], name)
            if p:
                sides[other]["ev"].setdefault(str(p[0]), []).append(["og", mnt])
            continue
        pool = sides[side]["start"] + sides[side]["subs"]
        if kind == "sub":
            if extra.startswith("Off:") and not find_player(sides[side]["subs"], name):
                # 페이지가 들어간/나간 선수를 뒤바꿔 적은 경우(선발이 <b>, 벤치 선수가 Off:) 바로잡는다
                o = extra.replace("Off:", "").strip()
                if find_player(sides[side]["start"], name) and find_player(sides[side].get("_bench", []) + sides[side]["subs"], o):
                    name, extra = o, "Off: " + name
            on = find_player(sides[side]["subs"], name)
            if not on:   # 페이지 벤치 목록에 들어간 표시가 빠진 경우
                on = find_player(sides[side].get("_bench", []), name)
                if on:
                    sides[side]["_bench"].remove(on)
                    on[2] = mnt
                    sides[side]["subs"].append(on)
                    pool = sides[side]["start"] + sides[side]["subs"]
            off = find_player(sides[side]["start"] + sides[side]["subs"], extra.replace("Off:", "").strip()) if extra.startswith("Off:") else None
            if on and off:
                while len(on) < 4:
                    on.append("")
                on[3] = off[0]           # 사건 목록에 적힌 짝이므로 확정
                if off in sides[side]["start"] and len(off) < 3:
                    off.append(mnt)      # 라인업 그림에 나간 표시가 빠진 선발(예: 외데고르)도 채운다
            continue
        p = find_player(pool, name)
        if p:
            sides[side]["ev"].setdefault(str(p[0]), []).append([kind, mnt])
        if kind in ("g", "pg") and extra.startswith("Assist:"):
            a = find_player(pool, extra.replace("Assist:", "").strip())
            if a:
                sides[side]["ev"].setdefault(str(a[0]), []).append(["a", mnt])


def rows_of(side):
    """선발 목록을 포메이션 줄로 나눈 (시작 위치, 길이) 목록. 포메이션이 안 맞으면 None"""
    try:
        nums = [int(x) for x in side.get("formation", "").split("-") if x]
    except ValueError:
        return None
    if sum(nums) != len(side.get("start", [])) - 1:
        return None
    out, i = [(0, 1)], 1
    for n in nums:
        out.append((i, n))
        i += n
    return out


SWITCH_UTC = "2026-10-28"   # 출처 페이지가 줄 순서를 바꾼 때 (이 전 경기는 오른쪽→왼쪽으로 적혀 있음)


def fix_orientation(details, matches, players):
    """출처 페이지는 2026-27 시즌 10월 25일 경기까지 줄마다 오른쪽→왼쪽, 10월 31일 경기부터 왼쪽→오른쪽으로 적었다.
    경기마다 측면 선수(우리 선수단 세부 포지션이 LB·LWB·LM·LW 또는 RB·RWB·RM·RW 한쪽뿐인 선수)가 맞는 쪽에 있는지 세어
    거꾸로가 많으면 두 팀 줄 순서를 모두 뒤집는다. 세어 볼 선수가 없으면 날짜로 정한다.
    맞춘 경기에는 "ord": "lr"을 적어 다시 돌려도 또 뒤집지 않는다. 뒤집은 경기 수를 돌려준다."""
    by_id = {m["id"]: m for m in matches}
    side_of = {}
    for p in players:
        t = " ".join(p.get("positions") or [])
        left, right = bool(re.search(r"L(B|WB|M|W)", t)), bool(re.search(r"R(B|WB|M|W)", t))
        if left != right:
            side_of[(p["teamId"], p.get("no"))] = 0 if left else 1
    flipped = 0
    for mid, v in details.items():
        if v.get("ord") == "lr" or mid not in by_id:
            continue
        vote, rows = 0, {}
        for s in ("home", "away"):
            rows[s] = rows_of(v[s]) or []
            for a, n in rows[s]:
                for k in range(n):
                    sd = side_of.get((by_id[mid][s], v[s]["start"][a + k][0]))
                    if sd is None or n < 2 or 2 * k == n - 1:
                        continue
                    vote += 1 if (2 * k < n - 1) == (sd == 0) else -1
        if vote < 0 or (vote == 0 and by_id[mid]["utc"] < SWITCH_UTC):
            for s in ("home", "away"):
                for a, n in rows[s]:
                    v[s]["start"][a:a + n] = v[s]["start"][a:a + n][::-1]
            flipped += 1
        v["ord"] = "lr"
    return flipped


def main():
    redo = "--all" in sys.argv
    teams = {t["id"]: t for t in load_js(EPL / "teams.js", "window.DATA.epl.teams")}
    matches = load_js(EPL / "matches.js", "window.DATA.epl.matches")
    players = load_js(EPL / "players.js", "window.DATA.epl.players")
    try:
        old = load_js(OUT, "window.DATA.epl.details") if OUT.exists() else {}
    except (ValueError, AttributeError):
        old = {}  # 손으로 적던 시절의 파일(주석 포함)은 JSON이 아니라서 새로 만든다
    old_snap = json.dumps(old, sort_keys=True, ensure_ascii=False)   # 아래에서 old 안의 목록을 고치므로 미리 떠 둔다

    def korean(team, no, shown):
        """같은 팀·같은 등번호이고 이름 단어가 하나라도 겹치면(성, 또는 "Gabriel"처럼 한 단어 이름) 한글 이름,
        아니면 성이 맞는 선수가 한 명뿐일 때 그 이름, 그래도 없으면 페이지 표기 그대로"""
        shown = html.unescape(html.unescape(shown))
        words = [w for w in re.split(r"[\s.]+", fold(shown)) if len(w) > 1]
        last = words[-1] if words else ""
        tp = [p for p in players if p["teamId"] == team]
        for p in tp:
            if p.get("no") == no and set(words) & set(fold(p["name"]).split()):
                return p.get("ko") or p["name"]
        same = [p for p in tp if fold(p["name"]).split()[-1] == last]
        if len(same) == 1:
            return same[0].get("ko") or same[0]["name"]
        return shown

    if "--remap" in sys.argv:  # 내려받지 않고, 이미 모은 기록의 영어 이름만 다시 한글로 맞춰 본다
        by_id = {m["id"]: m for m in matches}
        for mid, v in old.items():
            for s, team in (("home", by_id[mid]["home"]), ("away", by_id[mid]["away"])):
                for p in v[s]["start"] + v[s]["subs"]:
                    if re.search("[A-Za-z&]", p[1]):
                        p[1] = korean(team, p[0], p[1])
        todo = []
        print("이름 다시 맞추기만 해요")

    if "--remap" not in sys.argv:
        todo = [m for m in matches if m["season"] == SEASON and m["status"] == "finished" and m.get("score")
                and (redo or m["id"] not in old)]
    print("받을 경기 %d개 (이미 있는 경기 %d개)" % (len(todo), len(old)))
    found, skipped, failed = {}, [], []
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    for i, m in enumerate(todo):
        url = BASE % (SEASON, SLUG.get(m["home"], m["home"]), SLUG.get(m["away"], m["away"]))
        if i:
            time.sleep(1.5)
        try:
            page = get(url)
        except (urllib.error.URLError, OSError) as e:
            failed.append("%s (%s)" % (m["id"], getattr(e, "code", e)))
            continue
        score, sides, stats = parse(page)
        problem = None
        if score != m["score"]:
            problem = "점수 다름 %s vs 우리 %s" % (score, m["score"])
        elif not sides:
            problem = "라인업 없음"
        else:
            for s in ("home", "away"):
                st, f = sides[s]["start"], [int(x) for x in sides[s]["formation"].split("-") if x.isdigit()]
                if len(st) != 11 or sum(f) != 10:
                    problem = "%s 선발 %d명/포메이션 %s" % (s, len(st), sides[s]["formation"])
        if problem:
            skipped.append("%s: %s" % (m["id"], problem))
            continue
        for s, team in (("home", m["home"]), ("away", m["away"])):
            sides[s]["subs"].sort(key=lambda p: sum(int(x) for x in p[2].split("+")) if p[2] else 999)
            pair_subs(sides[s], lambda no, t=team: next((p["pos"] for p in players if p["teamId"] == t and p.get("no") == no), None))
        attach_events(sides, timeline(page))   # 사건 목록의 짝이 있으면 위 추정을 덮어쓴다
        for s in ("home", "away"):
            sides[s].pop("_bench", None)
            sides[s]["subs"].sort(key=lambda p: sum(int(x) for x in p[2].split("+")) if p[2] else 999)
        for s, team in (("home", m["home"]), ("away", m["away"])):
            for p in sides[s]["start"] + sides[s]["subs"]:
                p[1] = korean(team, p[0], p[1])
        ko = dict(STAT_KO)
        order = {k: n for n, (k, _) in enumerate(STAT_KO)}
        st = [[ko[k], a, b] for k, a, b in stats if k in ko and not (k == "Red cards" and a == 0 and b == 0)]
        st.sort(key=lambda r: order[[k for k, v in STAT_KO if v == r[0]][0]])
        found[m["id"]] = {"src": "dave.sport 매치 센터 (%s 확인)" % today, "home": sides["home"], "away": sides["away"], "stats": st}
        print("  %s %s-%s 완료" % (m["id"], m["home"], m["away"]))

    merged = dict(old)
    merged.update(found)
    print("좌우 순서를 뒤집어 맞춘 경기 %d개" % fix_orientation(merged, matches, players))
    if "--remap" in sys.argv:
        old = {}  # 이름을 고쳤으니 항상 새로 쓴다
    print("이번에 받은 경기 %d개, 전체 %d개" % (len(found), len(merged)))
    if skipped:
        print("검사에 걸려 건너뛴 경기 %d개:" % len(skipped))
        for s in skipped[:20]:
            print("  -", s)
    if failed:
        print("페이지를 못 받은 경기 %d개: %s" % (len(failed), failed[:10]))
    if json.dumps(merged, sort_keys=True, ensure_ascii=False) == old_snap:
        print("바뀐 게 없어서 파일을 쓰지 않았어요.")
        return
    body = ",\n".join('  "%s": %s' % (k, json.dumps(v, ensure_ascii=False, separators=(",", ":"))) for k, v in sorted(merged.items()))
    OUT.write_text(
        "// 자동 생성 파일 (tools/fetch_match_details.py). 직접 고치지 마세요.\n"
        "// 출처: dave.sport 프리미어리그 매치 센터 (경기별 공개 페이지). 점수가 우리 데이터와 같은 경기만 담았어요.\n"
        "// 형식: 경기 id → {src, home/away: {formation, start: [[등번호, 이름]...] (골키퍼→수비→미드→공격, 줄마다 왼쪽→오른쪽),\n"
        "//        (선발 3번째 칸 = 교체돼 나간 분), subs: [[등번호, 이름, 들어온 분, 나간 선발 등번호 또는 후보 등번호 목록]...],\n"
        "//        ord: \"lr\" = 줄 순서를 왼쪽→오른쪽으로 맞춤(fix_orientation),\n"
        "//        ev: {등번호: [[g 골|pg 페널티 골|og 자책골|a 어시스트|y 경고|r 퇴장, 분]...]}}, stats: [[항목, 홈, 원정]...]}\n"
        "// 이름은 우리 선수단과 등번호·성이 맞으면 한글, 아니면 페이지 표기. 빈 이름(\"\")이면 앱이 등번호로 찾아요.\n"
        "window.DATA = window.DATA || {};\nwindow.DATA.epl = window.DATA.epl || {};\n"
        "window.DATA.epl.details = {\n%s\n};\n" % body, encoding="utf-8")
    print("match_details.js를 썼어요")


if __name__ == "__main__":
    main()
