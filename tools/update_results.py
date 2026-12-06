# -*- coding: utf-8 -*-
"""현재 시즌(2026-27) 일정·결과 갱신 스크립트 (개발·자동화용, 배포물에 포함되지 않음).

출처: football-data.org v4 /competitions/PL/matches?season=2026 (무료 키 필요, 한 번에 1회 호출)
키는 환경변수 FOOTBALL_DATA_KEY로만 읽는다. 파일에도 화면에도 쓰지 않는다.

    PowerShell:  $env:FOOTBALL_DATA_KEY = "키"; python -X utf8 -I tools/update_results.py
    테스트용:    python -X utf8 -I tools/update_results.py --from-file 응답.json   (키·네트워크 없이)

동작
- 기존 data/epl/matches.js의 현재 시즌 경기만 갱신한다. 지난 시즌은 건드리지 않는다.
- 팀은 이름(영문)을 정규화해 data/epl/teams.js의 팀 id와 맞춘다. 맞지 않는 팀이 있으면
  임의로 만들지 않고 목록만 보고한 뒤 아무것도 쓰지 않고 끝낸다.
- 경기 id는 (홈, 원정) 쌍으로 기존 경기와 맞춰 그대로 보존한다(한 시즌에 같은 홈·원정 쌍은 한 번뿐).
- 점수는 정규시간(fullTime) 값만 쓴다. FINISHED가 아니면 예정 경기로 둔다.
- 갱신 결과가 기존과 같으면 파일을 쓰지 않는다. 바뀌었을 때만 matches.js와 data/meta.js(마지막 갱신 시각)를 쓴다.
- 이상한 응답(경기 수 부족, 끝난 경기가 줄어듦)이면 쓰지 않고 실패로 끝낸다.
"""
import json
import os
import re
import sys
import unicodedata
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EPL = ROOT / "data" / "epl"
META = ROOT / "data" / "meta.js"
SEASON = "2026-27"            # 앱 데이터의 현재 시즌 이름
API_SEASON = SEASON[:4]        # API는 시즌 시작 연도를 쓴다
URL = "https://api.football-data.org/v4/competitions/PL/matches?season=" + API_SEASON


def norm(name):
    s = unicodedata.normalize("NFD", name)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower().replace("&", " and ")
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    return " ".join(w for w in s.split() if w not in ("fc", "afc"))


def load_js(path, key):
    text = path.read_text(encoding="utf-8")
    return json.loads(re.search(re.escape(key) + r" = (.*);\s*$", text, re.S).group(1))


def fetch_api():
    key = os.environ.get("FOOTBALL_DATA_KEY")
    if not key:
        raise SystemExit("환경변수 FOOTBALL_DATA_KEY가 없어요. (GitHub에서는 저장소 Secrets에 넣어요)")
    req = urllib.request.Request(URL, headers={"X-Auth-Token": key})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:  # 키 값은 출력하지 않고, 상태 코드와 API가 돌려준 안내 문구만 보여준다
        try:
            msg = json.loads(e.read().decode("utf-8")).get("message", "")
        except Exception:
            msg = ""
        hint = " → 키가 틀렸을 수 있어요. 저장소 Secrets의 FOOTBALL_DATA_KEY를 확인하세요." if e.code in (400, 401, 403) else ""
        raise SystemExit("API 호출 실패: HTTP %d %s%s" % (e.code, msg[:200], hint))
    except urllib.error.URLError as e:
        raise SystemExit("football-data.org에 연결하지 못했어요: %s" % e.reason)


# fixturedownload.com은 팀 이름을 줄여 쓴다. 팀 이름(영문) 정규화로 안 맞는 것만 여기서 팀 id로 연결한다.
# (모르는 이름은 임의로 추측하지 않고, 위에서처럼 보고하고 중단한다)
FIXTUREDOWNLOAD_ALIAS = {
    "man city": "manchester-city", "man utd": "manchester-united", "spurs": "tottenham-hotspur",
    "nott m forest": "nottingham-forest", "newcastle": "newcastle-united", "brighton": "brighton-and-hove-albion",
    "hull": "hull-city", "coventry": "coventry-city", "ipswich": "ipswich-town", "leeds": "leeds-united",
}


def from_fixturedownload(rows):
    """fixturedownload.com JSON(목록)을 football-data.org 응답과 같은 모양으로 바꾼다."""
    out = []
    for r in rows:
        h, a = r.get("HomeScore", r.get("HomeTeamScore")), r.get("AwayScore", r.get("AwayTeamScore"))
        done = h is not None and a is not None
        out.append({
            "utcDate": r["DateUtc"].strip().replace(" ", "T").replace("Z", "") + "Z" if r.get("DateUtc") else None,
            "status": "FINISHED" if done else "TIMED",
            "matchday": r.get("RoundNumber"),
            "homeTeam": {"name": r["HomeTeam"]}, "awayTeam": {"name": r["AwayTeam"]},
            "score": {"fullTime": {"home": h if done else None, "away": a if done else None}},
        })
    return out


def score_of(m):
    ft = (m.get("score") or {}).get("fullTime") or {}
    h, a = ft.get("home"), ft.get("away")
    return [h, a] if h is not None and a is not None else None


def main():
    source = "football-data.org"
    if "--from-file" in sys.argv:
        data = json.loads(Path(sys.argv[sys.argv.index("--from-file") + 1]).read_text(encoding="utf-8-sig"))
        if isinstance(data, list):  # fixturedownload.com에서 직접 내려받은 JSON(목록)
            data = {"matches": from_fixturedownload(data)}
            source = "fixturedownload.com"
    else:
        data = fetch_api()
    api = data.get("matches") or []

    teams = load_js(EPL / "teams.js", "window.DATA.epl.teams")
    matches = load_js(EPL / "matches.js", "window.DATA.epl.matches")
    by_name = {norm(t["en"]): t["id"] for t in teams}
    by_tla = {t["short"]: t["id"] for t in teams}

    # 1) 팀 이름 매칭: 이름이 안 맞으면 약칭(tla)으로, 그래도 안 맞으면 보고만 한다
    valid = set(by_tla.values())

    def team_id(t):
        n = norm(t.get("name") or "")
        alias = FIXTUREDOWNLOAD_ALIAS.get(n)
        return by_name.get(n) or (alias if alias in valid else None) or by_tla.get(t.get("tla") or "")

    unknown = {}
    for m in api:
        for side in ("homeTeam", "awayTeam"):
            t = m[side]
            if not team_id(t):
                unknown[t.get("name") or str(t.get("id"))] = t.get("tla")
    if unknown:
        print("팀 id를 맞추지 못한 팀(임의로 만들지 않았어요, 아무것도 쓰지 않았어요):")
        for n, tla in sorted(unknown.items()):
            print("  %s (%s)" % (n, tla))
        raise SystemExit(1)

    cur = [m for m in matches if m["season"] == SEASON]
    old_fin = sum(1 for m in cur if m["status"] == "finished")
    slot = {(m["home"], m["away"]): m for m in cur}

    # 2) 경기 갱신
    new, seen, extra = [], set(), []
    for a in api:
        key = (team_id(a["homeTeam"]), team_id(a["awayTeam"]))
        old = slot.get(key)
        if old is None or key in seen:
            extra.append("%s - %s" % (a["homeTeam"].get("name"), a["awayTeam"].get("name")))
            continue
        seen.add(key)
        sc = score_of(a) if a.get("status") == "FINISHED" else None
        upd = dict(old)
        if a.get("utcDate"):
            upd["utc"] = a["utcDate"][:19] + "Z"
        if a.get("matchday"):
            upd["round"] = int(a["matchday"])
        upd["status"] = "finished" if sc else "scheduled"
        upd["score"] = sc
        new.append(upd)
    missing = [k for k in slot if k not in seen]

    # 3) 안전 점검: 문제가 있으면 쓰지 않는다
    problems = []
    if extra:
        problems.append("기존 일정에 없는 경기 %d개: %s" % (len(extra), extra[:5]))
    if missing:
        problems.append("응답에 없는 기존 경기 %d개: %s" % (len(missing), missing[:5]))
    new_fin = sum(1 for m in new if m["status"] == "finished")
    if new_fin < old_fin:
        problems.append("끝난 경기가 %d개에서 %d개로 줄었어요(잘못된 응답일 수 있어요)" % (old_fin, new_fin))
    if problems:
        print("응답이 기존 데이터와 맞지 않아 아무것도 쓰지 않았어요:")
        for p in problems:
            print("  -", p)
        raise SystemExit(1)

    # 4) 바뀐 게 있을 때만 쓴다
    old_by_id = {m["id"]: m for m in cur}
    changed = [m for m in new if m != old_by_id[m["id"]]]
    print("현재 시즌 경기 %d개, 끝남 %d개(이전 %d개), 바뀐 경기 %d개" % (len(new), new_fin, old_fin, len(changed)))
    if not changed:
        print("바뀐 게 없어서 파일을 쓰지 않았어요.")
        return

    new_by_id = {m["id"]: m for m in new}
    out = [new_by_id.get(m["id"], m) for m in matches]
    out.sort(key=lambda x: (x["utc"], x["id"]))
    body = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    (EPL / "matches.js").write_text(
        "// 자동 생성 파일 (과거 시즌: tools/fetch_epl.py, 현재 시즌: tools/update_results.py). 직접 고치지 마세요.\n"
        "window.DATA = window.DATA || {};\nwindow.DATA.epl = window.DATA.epl || {};\n"
        "window.DATA.epl.matches = %s;\n" % body, encoding="utf-8")
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    META.write_text(
        "// 자동 생성 파일 (tools/update_results.py). 일정·결과가 마지막으로 바뀐 시각(UTC)이에요.\n"
        "window.DATA = window.DATA || {};\n"
        'window.DATA.meta = {"updatedAt":"%s","source":"%s"};\n' % (now, source), encoding="utf-8")
    print("matches.js, meta.js를 썼어요 (%s)" % now)


if __name__ == "__main__":
    main()
