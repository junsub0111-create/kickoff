# -*- coding: utf-8 -*-
"""EPL 일정/결과 수집 스크립트 (개발 중 1회 실행, 배포물에 포함되지 않음).

출처: openfootball/football.json (CC0-1.0 공개 도메인)
실행: python -I tools/fetch_epl.py
결과: data/epl/teams.js, data/epl/matches.js
- 시각은 원본이 영국 현지 시각(Europe/London)이므로 UTC ISO로 바꿔 저장한다.
- 점수는 90분(정규시간) 기준 ft 값만 쓴다. ft가 없는 경기는 예정 경기로 둔다.
"""
import json
import re
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "epl"
BASE = "https://raw.githubusercontent.com/openfootball/football.json/master/{season}/en.1.json"
SEASONS = ["2023-24", "2024-25", "2025-26", "2026-27"]  # 마지막이 현재 시즌
COMP = "epl"

# 팀 약칭과 대표색(원형 뱃지용). 엠블럼은 쓰지 않는다.
TEAM_INFO = {
    "AFC Bournemouth": ("본머스", "BOU", "#DA291C"),
    "Arsenal FC": ("아스널", "ARS", "#EF0107"),
    "Aston Villa FC": ("애스턴 빌라", "AVL", "#670E36"),
    "Brentford FC": ("브렌트퍼드", "BRE", "#E30613"),
    "Brighton & Hove Albion FC": ("브라이턴", "BHA", "#0057B8"),
    "Burnley FC": ("번리", "BUR", "#6C1D45"),
    "Chelsea FC": ("첼시", "CHE", "#034694"),
    "Coventry City FC": ("코번트리", "COV", "#59CBE8"),
    "Crystal Palace FC": ("크리스털 팰리스", "CRY", "#1B458F"),
    "Everton FC": ("에버턴", "EVE", "#003399"),
    "Fulham FC": ("풀럼", "FUL", "#000000"),
    "Hull City AFC": ("헐 시티", "HUL", "#F5A12D"),
    "Ipswich Town FC": ("입스위치", "IPS", "#3A64A3"),
    "Leeds United FC": ("리즈", "LEE", "#FFCD00"),
    "Leicester City FC": ("레스터", "LEI", "#003090"),
    "Liverpool FC": ("리버풀", "LIV", "#C8102E"),
    "Luton Town FC": ("루턴", "LUT", "#F78F1E"),
    "Manchester City FC": ("맨체스터 시티", "MCI", "#6CABDD"),
    "Manchester United FC": ("맨체스터 유나이티드", "MUN", "#DA291C"),
    "Newcastle United FC": ("뉴캐슬", "NEW", "#241F20"),
    "Nottingham Forest FC": ("노팅엄 포레스트", "NFO", "#DD0000"),
    "Sheffield United FC": ("셰필드 유나이티드", "SHU", "#EE2737"),
    "Southampton FC": ("사우샘프턴", "SOU", "#D71920"),
    "Sunderland AFC": ("선덜랜드", "SUN", "#EB172B"),
    "Tottenham Hotspur FC": ("토트넘", "TOT", "#132257"),
    "West Ham United FC": ("웨스트햄", "WHU", "#7A263A"),
    "Wolverhampton Wanderers FC": ("울버햄튼", "WOL", "#FDB913"),
}


def slug(name):
    s = re.sub(r"\b(FC|AFC)\b", "", name)
    s = re.sub(r"[^a-z0-9]+", "-", s.lower().replace("&", "and"))
    return s.strip("-")


def fetch(season):
    with urllib.request.urlopen(BASE.format(season=season), timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def last_sunday(year, month):
    d = datetime(year, month, 31 if month in (3, 10) else 28)
    return d - timedelta(days=(d.weekday() + 1) % 7)


def to_utc_iso(date, time):
    """영국 현지 시각 -> UTC. 서머타임(BST)은 3월 마지막 일요일 01:00 UTC ~ 10월 마지막 일요일 01:00 UTC.
    (tzdata 패키지 설치 없이 쓰려고 직접 계산한다.)"""
    local = datetime.strptime(f"{date} {time}", "%Y-%m-%d %H:%M")
    start = last_sunday(local.year, 3) + timedelta(hours=1)
    end = last_sunday(local.year, 10) + timedelta(hours=1)
    utc = local - timedelta(hours=1)  # BST 가정
    if not (start <= utc < end):
        utc = local  # GMT
    return utc.strftime("%Y-%m-%dT%H:%M:00Z")


def write_js(path, key, value):
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    path.write_text(
        "// 자동 생성 파일 (tools/fetch_epl.py). 직접 고치지 마세요.\n"
        "window.DATA = window.DATA || {};\n"
        "window.DATA.%s = window.DATA.%s || {};\n"
        "window.DATA.%s.%s = %s;\n" % (COMP, COMP, COMP, key, text),
        encoding="utf-8")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    matches, used = [], set()
    current = set()
    for season in SEASONS:
        data = fetch(season)
        for i, m in enumerate(data["matches"]):
            sc = m.get("score")
            # 원본 형식이 시즌마다 달라서 둘 다 처리: {"ft":[h,a]} 또는 [h,a]
            ft = sc.get("ft") if isinstance(sc, dict) else (sc if isinstance(sc, list) and len(sc) == 2 else None)
            home, away = slug(m["team1"]), slug(m["team2"])
            used.update([m["team1"], m["team2"]])
            if season == SEASONS[-1]:
                current.update([m["team1"], m["team2"]])
            rnd = re.sub(r"\D", "", m.get("round", "")) or "0"
            matches.append({
                "id": f"{COMP}-{season}-{i + 1:03d}",
                "comp": COMP,
                "season": season,
                "round": int(rnd),
                "utc": to_utc_iso(m["date"], m["time"]),
                "home": home,
                "away": away,
                "status": "finished" if ft else "scheduled",
                "score": ft if ft else None,
            })
    matches.sort(key=lambda x: (x["utc"], x["id"]))

    missing = sorted(n for n in used if n not in TEAM_INFO)
    if missing:
        raise SystemExit("팀 정보(약칭/색)가 없는 팀이 있어요: %s" % missing)
    teams = []
    for name in sorted(used):
        ko, short, color = TEAM_INFO[name]
        teams.append({"id": slug(name), "name": ko, "en": name, "short": short,
                      "color": color, "current": name in current})

    write_js(OUT / "teams.js", "teams", teams)
    write_js(OUT / "matches.js", "matches", matches)

    fin = [m for m in matches if m["status"] == "finished"]
    print("팀 %d개 (현재 시즌 %d개)" % (len(teams), len(current)))
    print("경기 %d개 (끝남 %d, 예정 %d)" % (len(matches), len(fin), len(matches) - len(fin)))
    print("날짜 범위 %s ~ %s" % (matches[0]["utc"], matches[-1]["utc"]))
    print("마지막 결과 %s" % fin[-1]["utc"])


if __name__ == "__main__":
    main()
