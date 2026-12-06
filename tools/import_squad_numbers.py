# -*- coding: utf-8 -*-
"""사용자가 구한 선수 표(inputs/squad_numbers.csv)를 앱용 데이터로 정리한다 (개발용).

입력 CSV 열: team(팀 id), number(등번호), name(영문 이름), ko(한글 표기), pos(GK|DF|MF|FW, 선택)
- data/epl/players.js의 선수와 이름으로 맞춰서 등번호와 한글 이름을 붙인다.
- 못 맞춘 줄은 목록으로 출력한다 (임의로 새 선수를 만들지 않는다).
결과: data/epl/player_extra.js  { 선수id: { no, ko } }
실행: python -X utf8 -I tools/import_squad_numbers.py
"""
import csv
import difflib
import json
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "inputs" / "squad_numbers.csv"
OUT = ROOT / "data" / "epl" / "player_extra.js"


def load_js(path, key):
    text = path.read_text(encoding="utf-8")
    return json.loads(text.split(key + " = ", 1)[1].rstrip().rstrip(";"))


def fold(s):
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = s.replace("ø", "o").replace("Ø", "O").replace("ł", "l").replace("đ", "d")
    return " ".join("".join(c if c.isalnum() else " " for c in s.lower()).split())


def main():
    players = load_js(ROOT / "data" / "epl" / "players.js", "players")
    by_team = {}
    for p in players:
        by_team.setdefault(p["team"], []).append(p)

    extra, unmatched, fuzzy, used = {}, [], [], set()
    with SRC.open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        team, name = r["team"].strip(), r["name"].strip()
        cands = [p for p in by_team.get(team, []) if p["id"] not in used]
        key = fold(name)
        hit = next((p for p in cands if fold(p["name"]) == key), None)
        if hit is None:  # 이름이 조금 다른 경우(풀네임/짧은 이름): 한쪽이 다른 쪽을 포함하거나 매우 비슷할 때만
            best, score = None, 0
            for p in cands:
                k2 = fold(p["name"])
                s = difflib.SequenceMatcher(None, key, k2).ratio()
                if key in k2 or k2 in key:
                    s = max(s, 0.9)
                if s > score:
                    best, score = p, s
            if best is not None and score >= 0.85:
                hit = best
                fuzzy.append((name, best["name"], round(score, 2)))
        if hit is None:
            unmatched.append((team, r["number"], name, r.get("ko", "")))
            continue
        used.add(hit["id"])
        item = {"no": int(r["number"])}
        if r.get("ko"):
            item["ko"] = r["ko"].strip()
        extra[hit["id"]] = item

    OUT.write_text(
        "// 자동 생성 파일 (tools/import_squad_numbers.py). 직접 고치지 마세요.\n"
        "// 사용자가 제공한 표에서 가져온 등번호(no)와 한글 이름(ko). 선수id -> { no, ko }\n"
        "window.DATA = window.DATA || {};\n"
        "window.DATA.epl = window.DATA.epl || {};\n"
        "window.DATA.epl.playerExtra = %s;\n" % json.dumps(extra, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8")
    print("입력 %d줄 -> 맞춘 선수 %d명" % (len(rows), len(extra)))
    if fuzzy:
        print("이름이 조금 달라 비슷하게 맞춘 것:")
        for a, b, s in fuzzy:
            print("  %s  ->  %s (%.2f)" % (a, b, s))
    if unmatched:
        print("선수 명단(players.js)에서 못 찾은 줄 %d개:" % len(unmatched))
        for t, n, name, ko in unmatched:
            print("  %s #%s %s (%s)" % (t, n, name, ko))
    # 반대로, 명단에는 있는데 표에 없는 선수
    teams = {r["team"].strip() for r in rows}
    for t in sorted(teams):
        left = [p["name"] for p in by_team.get(t, []) if p["id"] not in used]
        if left:
            print("%s 명단에만 있는 선수 %d명: %s" % (t, len(left), ", ".join(left)))


if __name__ == "__main__":
    main()
