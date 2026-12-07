# -*- coding: utf-8 -*-
"""football-data.org 무료 키로 득점자·득점 시간 정보를 받을 수 있는지 확인하는 1회용 스크립트 (개발용, 배포물 아님).

키는 환경변수 FOOTBALL_DATA_KEY, 없으면 화면에 보이지 않게 입력받는다. 키는 출력하지도, 파일에 쓰지도 않는다.
    python -X utf8 -I tools/check_goals.py
"""
import getpass
import json
import os
import urllib.error
import urllib.request

BASE = "https://api.football-data.org/v4"


def get(path, key):
    req = urllib.request.Request(BASE + path, headers={"X-Auth-Token": key})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        try:
            msg = json.loads(e.read().decode("utf-8")).get("message", "")
        except Exception:
            msg = ""
        raise SystemExit("API 호출 실패: HTTP %d %s" % (e.code, msg[:200]))


def main():
    key = os.environ.get("FOOTBALL_DATA_KEY") or getpass.getpass("football-data.org 키 (화면에 안 보여요): ").strip()
    lst = get("/competitions/PL/matches?season=2026&status=FINISHED", key)
    fin = lst.get("matches") or []
    print("끝난 경기 %d개 받음" % len(fin))
    print("목록 응답의 경기에 goals 항목:", "있음" if fin and "goals" in fin[-1] else "없음")
    if not fin:
        return
    m = fin[-1]
    d = get("/matches/%d" % m["id"], key)
    goals = d.get("goals")
    print("경기 상세(%s - %s, %s): goals 항목 %s" % (
        m["homeTeam"].get("shortName"), m["awayTeam"].get("shortName"),
        (m.get("score") or {}).get("fullTime"),
        "없음" if goals is None else "%d개" % len(goals)))
    for g in (goals or [])[:3]:
        print("  예시: %s분, %s, %s" % (g.get("minute"), (g.get("scorer") or {}).get("name"), (g.get("team") or {}).get("shortName")))
    print("이 내용을 Claude에게 알려 주세요.")


if __name__ == "__main__":
    main()
