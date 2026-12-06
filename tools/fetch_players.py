# -*- coding: utf-8 -*-
"""EPL 선수 명단 수집 스크립트 (개발 중 1회 실행, 배포물에 포함되지 않음).

출처: football-data.org v4 (무료 키 필요). 키는 환경변수 FOOTBALL_DATA_KEY로만 넘기고,
파일에는 절대 쓰지 않는다.
실행(PowerShell):
    $env:FOOTBALL_DATA_KEY = "발급받은키"
    python -I tools/fetch_players.py
결과: data/epl/players.js
저장하는 항목은 이름, 팀, 포지션, 국적, 등번호(응답에 있을 때만)뿐이다.
생년월일 등 다른 항목은 응답에 있어도 버린다.
"""
import json
import os
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "epl" / "players.js"
URL = "https://api.football-data.org/v4/competitions/PL/teams"

POS = {  # API 포지션 -> 앱 포지션
    "Goalkeeper": "GK", "Defence": "DF", "Defender": "DF",
    "Midfield": "MF", "Midfielder": "MF", "Offence": "FW", "Attacker": "FW",
}


def slug(name):
    s = re.sub(r"\b(FC|AFC)\b", "", name)
    s = re.sub(r"[^a-z0-9]+", "-", s.lower().replace("&", "and"))
    return s.strip("-")


def main():
    key = os.environ.get("FOOTBALL_DATA_KEY")
    if not key:
        raise SystemExit("환경변수 FOOTBALL_DATA_KEY가 없어요. 무료 키를 발급받아 설정해 주세요.")
    req = urllib.request.Request(URL, headers={"X-Auth-Token": key})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.loads(r.read().decode("utf-8"))

    players = []
    for team in data["teams"]:
        tid = slug(team["name"])
        for p in team.get("squad", []):
            players.append({
                "id": "epl-p%d" % p["id"],
                "name": p["name"],
                "team": tid,
                "pos": POS.get(p.get("position"), p.get("position") or "?"),
                "nation": p.get("nationality") or "",
                "no": p.get("shirtNumber"),
            })
    players.sort(key=lambda x: (x["team"], x["name"]))
    text = json.dumps(players, ensure_ascii=False, separators=(",", ":"))
    OUT.write_text(
        "// 자동 생성 파일 (tools/fetch_players.py). 직접 고치지 마세요.\n"
        "window.DATA = window.DATA || {};\n"
        "window.DATA.epl = window.DATA.epl || {};\n"
        "window.DATA.epl.players = %s;\n" % text, encoding="utf-8")
    print("팀 %d개, 선수 %d명" % (len(data["teams"]), len(players)))


if __name__ == "__main__":
    main()
