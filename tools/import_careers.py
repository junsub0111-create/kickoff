# -*- coding: utf-8 -*-
"""선수 경력 JSON(inputs/careers/*.json)을 읽어 data/epl/careers.js를 만든다 (개발용, 배포물 아님).

입력 형식 (팀별로 묶인 사전):
  { "01_Arsenal_FC": [ {"number": 1, "name": "David Raya",
        "career": [ {"club": "Brentford", "from": 2019, "to": 2024, "loan": false}, ... ],
        "confidence": "high", "source": "https://..."} , ... ], "02_Aston_Villa_FC": [...] }

실행:
    python -X utf8 -I tools/import_careers.py            # 점검 보고만 (파일을 쓰지 않음)
    python -X utf8 -I tools/import_careers.py --write    # 보고 + data/epl/careers.js 쓰기

원칙: 현재 명단(data/epl/players.js)과 팀 + 등번호 + 이름으로 맞춘다. 맞지 않는 선수는 고치지 않고 목록으로 보고한다.
      생년월일·사진 등 개인정보 필드가 있으면 쓰지 않는다 (경력 필드만 읽는다).
"""
import glob
import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "inputs" / "careers"
OUT = ROOT / "data" / "epl" / "careers.js"


def norm(s):
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower().replace("&", " ")
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    return " ".join(w for w in s.split() if w not in ("fc", "afc", "and"))


def load_js(path, key):
    t = path.read_text(encoding="utf-8")
    return json.loads(re.search(re.escape(key) + r" = (.*);\s*$", t, re.S).group(1))


def main():
    write = "--write" in sys.argv
    data = {}
    files = sorted(glob.glob(str(SRC / "*.json")))
    if not files:
        raise SystemExit("inputs/careers/ 에 JSON 파일이 없어요.")
    for f in files:
        d = json.loads(Path(f).read_text(encoding="utf-8-sig"))
        for k, v in d.items():
            if k in data:
                print("경고: 팀 키가 두 파일에 중복됨:", k)
            data[k] = v
    teams = load_js(ROOT / "data" / "epl" / "teams.js", "window.DATA.epl.teams")
    players = load_js(ROOT / "data" / "epl" / "players.js", "window.DATA.epl.players")
    t_by = {norm(t["en"]): t["id"] for t in teams if t.get("current")}
    cur = set(t_by.values())

    team_of, bad_team = {}, []
    for k in data:
        name = re.sub(r"^\d+_", "", k).replace("_", " ")
        tid = t_by.get(norm(name))
        if tid:
            team_of[k] = tid
        else:
            bad_team.append(k)
    missing_team = sorted(cur - set(team_of.values()))
    dup = [t for t, n in Counter(team_of.values()).items() if n > 1]

    by_team_no = {}
    by_team_name = {}
    for p in players:
        by_team_no[(p["teamId"], p["no"])] = p
        by_team_name[(p["teamId"], norm(p["name"]))] = p

    out, rep = {}, {"nomatch": [], "name_diff": [], "no_player_in_json": [], "bad_entry": [], "empty": [], "dupe": []}
    conf = Counter()
    entries = 0
    for k, lst in data.items():
        tid = team_of.get(k)
        if not tid:
            continue
        used = set()
        for e in lst:
            conf[e.get("confidence")] += 1
            p = by_team_no.get((tid, e.get("number")))
            how = "번호"
            if not p or norm(p["name"]) != norm(e.get("name")):
                alt = by_team_name.get((tid, norm(e.get("name"))))
                if alt:
                    p, how = alt, "이름"          # 번호가 달라도 같은 팀에서 이름이 같으면 맞춘다
                    rep["name_diff"].append((tid, e.get("number"), e.get("name"), "번호는 %s인데 이름으로 맞춤(명단 번호 %s)" % (e.get("number"), p["no"])))
                elif p:
                    rep["name_diff"].append((tid, e.get("number"), e.get("name"), "번호는 맞지만 이름이 달라 쓰지 않음(명단: %s)" % p["name"]))
                    p = None
                else:
                    rep["nomatch"].append((tid, e.get("number"), e.get("name")))
                    p = None
            if not p:
                continue
            if p["id"] in used:
                rep["dupe"].append((tid, e.get("name")))
                continue
            used.add(p["id"])
            clean = []
            for c in e.get("career") or []:
                ok = isinstance(c.get("club"), str) and c["club"].strip() and isinstance(c.get("from"), int) and \
                    (c.get("to") is None or isinstance(c.get("to"), int))
                if not ok:
                    rep["bad_entry"].append((tid, e.get("name"), c))
                    continue
                if c["to"] is not None and c["to"] < c["from"]:
                    rep["bad_entry"].append((tid, e.get("name"), "끝 연도가 시작보다 빠름: %s" % c))
                    continue
                clean.append({"club": c["club"].strip(), "from": c["from"], "to": c["to"], "loan": bool(c.get("loan"))})
            if not clean:
                rep["empty"].append((tid, e.get("name")))
                continue
            out[p["id"]] = {"career": clean, "conf": e.get("confidence") or None}
            entries += len(clean)
        # 명단에는 있는데 JSON에 없는 선수
        names_in_json = {norm(e.get("name")) for e in lst}
        nums_in_json = {e.get("number") for e in lst}
        for p in players:
            if p["teamId"] == tid and p["id"] not in used and p["no"] not in nums_in_json and norm(p["name"]) not in names_in_json:
                rep["no_player_in_json"].append((tid, p["no"], p["name"]))

    print("파일 %d개, 팀 %d개, JSON 선수 %d명" % (len(files), len(data), sum(len(v) for v in data.values())))
    print("팀 매칭 실패:", bad_team or "없음", "| 명단 20팀 중 빠진 팀:", missing_team or "없음", "| 중복:", dup or "없음")
    print("신뢰도 분포:", dict(conf))
    print("명단 선수 %d명 중 경력이 들어간 선수 %d명, 경력 줄 %d개" % (len(players), len(out), entries))
    for key, label in (("nomatch", "명단에서 찾지 못한 JSON 선수"), ("name_diff", "번호/이름이 어긋난 선수"),
                       ("no_player_in_json", "명단에는 있는데 JSON에 없는 선수"), ("bad_entry", "형식이 이상한 경력 줄"),
                       ("empty", "경력이 비어 있는 선수"), ("dupe", "중복 선수")):
        print("%s: %d건" % (label, len(rep[key])))
        for x in rep[key][:12]:
            print("   ", x)
        if len(rep[key]) > 12:
            print("    ... 외 %d건" % (len(rep[key]) - 12))

    if not write:
        print("\n(점검만 했어요. 파일은 쓰지 않았어요.)")
        return
    if bad_team or missing_team or dup:
        raise SystemExit("\n팀 매칭에 문제가 있어 쓰지 않았어요.")
    OUT.write_text(
        "// 자동 생성 파일 (tools/import_careers.py). 직접 고치지 마세요.\n"
        "// 출처: 사용자 제공 선수 경력 JSON (inputs/careers/, 위키백과 등 공개 정보 기반으로 정리된 값). 참고용이에요.\n"
        "// 형식: 선수id -> { career: [{club, from, to(null=현재), loan}], conf: 신뢰도(high|medium|low) }\n"
        "window.DATA = window.DATA || {};\nwindow.DATA.epl = window.DATA.epl || {};\n"
        "window.DATA.epl.careers = %s;\n" % json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("\ndata/epl/careers.js를 썼어요 (%d명)" % len(out))


if __name__ == "__main__":
    main()
