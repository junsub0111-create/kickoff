# -*- coding: utf-8 -*-
"""현재 시즌 득점 기록(누가, 몇 분에) 수집 스크립트 (개발·자동화용, 배포물에 포함되지 않음).

출처: 영어 위키백과의 구단별 시즌 문서("2026–27 Arsenal F.C. season" 등)의 경기 상자(Football box).
      라이선스 CC BY-SA 4.0 → 앱 하단과 README에 출처를 적는다.
키 필요 없음. 결과는 data/epl/goals.js (앱은 이 파일만 읽고 실행 중 외부를 부르지 않는다).

    python -X utf8 -I tools/fetch_goals.py

안전 규칙
- 득점 수가 우리 데이터의 점수와 정확히 맞는 경기만 쓴다(안 맞으면 그 경기는 건너뛴다, 지어내지 않는다).
- 한 팀 문서를 못 받아도 멈추지 않고, 이전에 모아 둔 기록은 지우지 않는다.
"""
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EPL = ROOT / "data" / "epl"
OUT = EPL / "goals.js"
SEASON = "2026-27"
WIKI_SEASON = "2026–27"   # 위키백과 문서 제목은 en dash
UA = "kickoff-calendar-data-bot/1.0 (https://github.com/junsub0111-create/kickoff)"


def load_js(path, key):
    text = path.read_text(encoding="utf-8")
    return json.loads(re.search(re.escape(key) + r" = (.*);\s*$", text, re.S).group(1))


def fold(s):
    """악센트 제거 + 소문자 (Ødegaard → odegaard)"""
    s = s.replace("ø", "o").replace("Ø", "O").replace("ł", "l").replace("ß", "ss")
    s = unicodedata.normalize("NFKD", s)
    return "".join(c for c in s if not unicodedata.combining(c)).lower()


def norm_team(s):
    s = fold(s).replace("&", "and")
    s = re.sub(r"\b(a\.?f\.?c\.?|f\.?c\.?)(?=\s|$)", " ", s)
    s = re.sub(r"[^a-z ]", " ", s)
    return " ".join(s.split())


def wiki_title(en):
    """우리 팀 영문 이름 → 위키백과 구단 문서 이름"""
    if en.startswith("AFC "):
        return en
    if en.endswith(" AFC"):
        return en[:-4] + " A.F.C."
    if en.endswith(" FC"):
        return en[:-3] + " F.C."
    return en


def fetch_raw(title):
    for _ in range(2):  # 넘겨주기(#REDIRECT) 한 번까지 따라간다
        url = "https://en.wikipedia.org/w/index.php?" + urllib.parse.urlencode({"title": title, "action": "raw"})
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=30) as r:
            text = r.read().decode("utf-8")
        m = re.match(r"\s*#REDIRECT\s*\[\[([^\]|#]+)", text, re.I)
        if not m:
            return text
        title = m.group(1)
    return text


def unlink(s):
    """[[A|B]] → B, [[A]] → A, 남은 틀·각주 제거"""
    s = re.sub(r"<ref[^>]*/>|<ref[^>]*>.*?</ref>", "", s, flags=re.S)
    s = re.sub(r"\[\[([^\]|]+)\|([^\]]+)\]\]", r"\2", s)
    s = re.sub(r"\[\[([^\]]+)\]\]", r"\1", s)
    return s.strip()


def link_target(s):
    m = re.search(r"\[\[([^\]|]+)", s)
    return m.group(1) if m else unlink(s)


def boxes(text):
    """Football box 틀마다 {필드: 값} 사전을 돌려준다 (여러 줄 값 포함)"""
    parts = re.split(r"\{\{\s*[Ff]ootball ?box\s*\n?", text)[1:]
    for p in parts:
        fields, key = {}, None
        for line in p.split("\n"):
            if line.strip() == "}}":
                break
            m = re.match(r"\s*\|\s*([a-z_0-9]+)\s*=\s*(.*)$", line)
            if m:
                key = m.group(1)
                fields[key] = m.group(2)
            elif key:
                fields[key] += "\n" + line
        yield fields


MIN_RE = re.compile(r"^\d{1,3}(\+\d{1,2})?'?$")
NOTE = {"pen": "pen", "pen.": "pen", "p": "pen", "penalty": "pen", "o.g.": "og", "og": "og", "o.g": "og"}


def parse_goals(val):
    """goals1/goals2 값 → [(이름(표시), 링크 대상, 분, 종류)]"""
    out = []
    for line in val.split("\n"):
        line = line.strip().lstrip("*").strip()
        if not line:
            continue
        for tm in re.finditer(r"\{\{\s*(goal|pengoal|owngoal)\s*\|([^}]*)\}\}", line, re.I):
            kind_default = {"pengoal": "pen", "owngoal": "og"}.get(tm.group(1).lower(), "")
            head = line[:line.find("{{")]
            name, target = unlink(head), link_target(head)
            if not name:
                continue
            goals = []
            for tok in [t.strip() for t in tm.group(2).split("|")]:
                if MIN_RE.match(tok):
                    goals.append([tok.rstrip("'"), kind_default])
                elif tok.lower() in NOTE and goals:
                    goals[-1][1] = NOTE[tok.lower()]
            for mnt, kind in goals:
                out.append((name, target, mnt, kind))
    return out


def minute_key(m):
    a, _, b = m.partition("+")
    return int(a) * 100 + (int(b) if b else 0)


def main():
    teams = load_js(EPL / "teams.js", "window.DATA.epl.teams")
    matches = load_js(EPL / "matches.js", "window.DATA.epl.matches")
    players = load_js(EPL / "players.js", "window.DATA.epl.players")
    cur = [m for m in matches if m["season"] == SEASON]
    ids_now = {m["home"] for m in cur} | {m["away"] for m in cur}
    now_teams = [t for t in teams if t["id"] in ids_now]
    by_norm = {norm_team(t["en"]): t["id"] for t in now_teams}
    by_pair = {(m["home"], m["away"]): m for m in cur}

    def team_of(s):
        for cand in (norm_team(link_target(s)), norm_team(unlink(s))):
            if cand in by_norm:
                return by_norm[cand]
            hits = [i for n, i in by_norm.items() if n.startswith(cand + " ") or cand.startswith(n)]
            if len(hits) == 1:
                return hits[0]
        return None

    # 한글 이름 찾기: 같은 팀 선수 중 전체 영문 이름 → 성(마지막 단어)이 하나뿐일 때만
    def ko_name(team, target, shown):
        tp = [p for p in players if p["teamId"] == team and p.get("ko")]
        full = fold(re.sub(r"\s*\(.*?\)\s*$", "", target))
        for p in tp:
            if fold(p["name"]) == full:
                return p["ko"]
        last = fold(shown).split()[-1] if shown.split() else ""
        same = [p for p in tp if fold(p["name"]).split()[-1] == last]
        return same[0]["ko"] if len(same) == 1 else None

    old = {}
    if OUT.exists():
        old = load_js(OUT, "window.DATA.epl.goals")
    found, bad, failed = {}, {}, []
    for t in now_teams:
        title = "%s %s season" % (WIKI_SEASON, wiki_title(t["en"]))
        try:
            text = fetch_raw(title)
        except (urllib.error.URLError, OSError) as e:
            failed.append("%s (%s)" % (t["id"], getattr(e, "code", e)))
            continue
        time.sleep(0.5)
        for b in boxes(text):
            rnd = unlink(b.get("round", ""))
            if not re.fullmatch(r"\d{1,2}", rnd.strip()):
                continue  # 리그 경기만 (컵·친선 제외)
            h, a = team_of(b.get("team1", "")), team_of(b.get("team2", ""))
            m = by_pair.get((h, a))
            if not m or m["status"] != "finished" or not m.get("score") or m["id"] in found:
                continue
            g1, g2 = parse_goals(b.get("goals1", "")), parse_goals(b.get("goals2", ""))
            if [len(g1), len(g2)] != list(m["score"]):
                bad[m["id"]] = "%s %d-%d인데 기록 %d-%d" % (m["id"], m["score"][0], m["score"][1], len(g1), len(g2))
                continue
            rows = []
            for side, lst in ((0, g1), (1, g2)):
                for name, target, mnt, kind in lst:
                    scorer_team = (a if side == 0 else h) if kind == "og" else (h if side == 0 else a)
                    row = {"s": side, "m": mnt, "n": name}
                    ko = ko_name(scorer_team, target, name)
                    if ko:
                        row["ko"] = ko
                    if kind:
                        row["k"] = kind
                    rows.append(row)
            rows.sort(key=lambda r: minute_key(r["m"]))
            found[m["id"]] = rows
            bad.pop(m["id"], None)

    merged = dict(old)
    merged.update(found)
    fin = [m for m in cur if m["status"] == "finished"]
    has = sum(1 for m in fin if m["id"] in merged)
    print("끝난 경기 %d개 중 득점 기록 %d개 (이번에 확인 %d개)" % (len(fin), has, len(found)))
    if failed:
        print("문서를 못 받은 팀:", ", ".join(failed))
    if bad:
        print("점수와 기록 수가 안 맞아 건너뛴 경기 %d개 (예: %s)" % (len(bad), list(bad.values())[:3]))
    if merged == old:
        print("바뀐 게 없어서 파일을 쓰지 않았어요.")
        return
    body = json.dumps(dict(sorted(merged.items())), ensure_ascii=False, separators=(",", ":"))
    OUT.write_text(
        "// 자동 생성 파일 (tools/fetch_goals.py). 직접 고치지 마세요.\n"
        "// 출처: 영어 위키백과 구단별 2026–27 시즌 문서 (CC BY-SA 4.0). 점수와 득점 수가 맞는 경기만 담았어요.\n"
        "// 형식: 경기 id → [{s: 0 홈 득점|1 원정 득점, m: 분, n: 위키백과 표기 이름, ko: 한글 이름(있으면), k: pen|og}]\n"
        "window.DATA = window.DATA || {};\nwindow.DATA.epl = window.DATA.epl || {};\n"
        "window.DATA.epl.goals = %s;\n" % body, encoding="utf-8")
    print("goals.js를 썼어요")


if __name__ == "__main__":
    sys.exit(main())
