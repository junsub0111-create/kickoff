# -*- coding: utf-8 -*-
"""순위표 검증 도구 (개발용). data/에 저장된 경기 결과로 시즌 순위를 계산해 글자로 출력한다.
공식 순위와 비교해 보는 용도다. 앱(js/standings.js)과 같은 규칙(승점 -> 득실차 -> 다득점)을 쓴다.

    python -X utf8 -I tools/check_standings.py            # 가장 최근 끝난 시즌
    python -X utf8 -I tools/check_standings.py 2024-25    # 시즌 지정
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load(path, key):
    text = path.read_text(encoding="utf-8")
    return json.loads(text.split(key + " = ", 1)[1].rstrip().rstrip(";"))


def main():
    teams = {t["id"]: t for t in load(ROOT / "data/epl/teams.js", "teams")}
    matches = load(ROOT / "data/epl/matches.js", "matches")
    season = sys.argv[1] if len(sys.argv) > 1 else None
    if season is None:  # 380경기가 모두 끝난 가장 최근 시즌
        for s in sorted({m["season"] for m in matches}, reverse=True):
            if sum(1 for m in matches if m["season"] == s and m["status"] == "finished") == 380:
                season = s
                break
    rows = {}
    for m in sorted((m for m in matches if m["season"] == season and m["status"] == "finished"), key=lambda m: m["utc"]):
        h, a = rows.setdefault(m["home"], [0, 0, 0, 0, 0, 0, 0]), rows.setdefault(m["away"], [0, 0, 0, 0, 0, 0, 0])
        hg, ag = m["score"]
        for r, gf, ga in ((h, hg, ag), (a, ag, hg)):
            r[0] += 1; r[4] += gf; r[5] += ga
        if hg > ag: h[1] += 1; a[3] += 1; h[6] += 3
        elif hg < ag: a[1] += 1; h[3] += 1; a[6] += 3
        else: h[2] += 1; a[2] += 1; h[6] += 1; a[6] += 1
    order = sorted(rows.items(), key=lambda kv: (-kv[1][6], -(kv[1][4] - kv[1][5]), -kv[1][4], kv[0]))
    print("%s 시즌 순위 (경기 %d개로 계산)" % (season, sum(r[0] for r in rows.values()) // 2))
    print("순위 팀                  경기  승  무  패  득점 실점 득실 승점")
    for i, (tid, r) in enumerate(order, 1):
        print("%2d   %-18s %3d %3d %3d %3d %4d %4d %+4d %4d" % (
            i, teams[tid]["en"][:18], r[0], r[1], r[2], r[3], r[4], r[5], r[4] - r[5], r[6]))
    # 내부 일관성 검사: 득점 합 = 실점 합, 승+무+패 = 경기 수
    assert sum(r[4] for r in rows.values()) == sum(r[5] for r in rows.values()), "득점 합과 실점 합이 달라요"
    assert all(r[1] + r[2] + r[3] == r[0] for r in rows.values()), "승무패 합이 경기 수와 달라요"
    print("내부 검사 통과: 득점 합 = 실점 합, 승+무+패 = 경기 수")


if __name__ == "__main__":
    main()
