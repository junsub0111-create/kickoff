"""사용자 제공 명단(tools/source/epl_2026_27_20.md)으로 data/epl/players.js를 만들고,
감독을 data/epl/teams.js의 manager 필드로 넣는다. (개발 중 실행용, 배포 대상 아님)

실행:
    python -X utf8 -I tools/import_squad_md.py            # 점검 보고만 (파일을 쓰지 않음)
    python -X utf8 -I tools/import_squad_md.py --write    # 보고 + players.js / teams.js 쓰기

원칙: 파일에 없는 정보는 만들지 않는다. 팀 매칭이 안 되면 고치지 않고 보고만 한다(--write도 중단).
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "tools" / "source" / "epl_2026_27_20.md"
TEAMS_JS = ROOT / "data" / "epl" / "teams.js"
PLAYERS_JS = ROOT / "data" / "epl" / "players.js"

# 범례(파일 머리말)에 정의된 세부 포지션 -> 그룹
LEGEND = {
    "GK": "GK",
    "CB": "DF", "RB": "DF", "LB": "DF", "RWB": "DF", "LWB": "DF",
    "DM": "MF", "CM": "MF", "AM": "MF",
    "RW": "FW", "LW": "FW", "ST": "FW", "CF": "FW",
}
MIN_SQUAD = 25


def norm(s):
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    s = s.replace("&", " and ")
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    words = [w for w in s.split() if w not in ("fc", "afc")]
    return " ".join(words)


def load_teams():
    text = TEAMS_JS.read_text(encoding="utf-8")
    m = re.search(r"window\.DATA\.epl\.teams = (\[.*\]);", text, re.S)
    return text, json.loads(m.group(1))


def parse(md):
    teams, cur = [], None
    for line in md.splitlines():
        h = re.match(r"^##\s+\d+\.\s*(.+?)\s*\((.+)\)\s*$", line)
        if h:
            cur = {"ko": h.group(1), "en": h.group(2), "manager": None, "rows": []}
            teams.append(cur)
            continue
        if cur is None:
            continue
        m = re.match(r"^\*\s*\*\*감독:\*\*\s*(.*)$", line)
        if m:
            cur["manager"] = m.group(1).strip() or None
            continue
        if line.startswith("|"):
            cells = [c.strip().replace("*", "").strip() for c in line.strip().strip("|").split("|")]
            if len(cells) < 4 or not re.fullmatch(r"\d+", cells[0]):
                continue  # 머리글·구분선
            cur["rows"].append({"no": int(cells[0]), "name": cells[1], "ko": cells[2], "pos": cells[3]})
    return teams


def main():
    write = "--write" in sys.argv
    md = SRC.read_text(encoding="utf-8")
    src_teams = parse(md)
    teams_text, teams = load_teams()
    current = [t for t in teams if t.get("current")]
    by_norm = {norm(t["en"]): t for t in teams}

    print(f"파일의 팀 {len(src_teams)}개, teams.js의 2026-27 팀(current) {len(current)}개\n")
    matched, unmatched = {}, []
    for st in src_teams:
        t = by_norm.get(norm(st["en"]))
        if t:
            matched[st["en"]] = t
        else:
            unmatched.append(st)
    print("[1] 팀 매칭")
    for st in src_teams:
        t = matched.get(st["en"])
        mark = f"-> {t['id']} ({t['en']}, current={t['current']})" if t else "-> 매칭 실패"
        print(f"  {st['en']} / {st['ko']} {mark}")
    ids = [t["id"] for t in matched.values()]
    dup = sorted({i for i in ids if ids.count(i) > 1})
    cur_ids = {t["id"] for t in current}
    missing_in_file = sorted(cur_ids - set(ids))
    extra_in_file = sorted(set(ids) - cur_ids)
    print(f"  매칭 실패: {[s['en'] for s in unmatched] or '없음'}")
    print(f"  파일에 중복 매칭된 id: {dup or '없음'}")
    print(f"  teams.js 2026-27 팀인데 파일에 없음: {missing_in_file or '없음'}")
    print(f"  파일에 있지만 teams.js 2026-27 팀이 아님: {extra_in_file or '없음'}")
    problems = bool(unmatched or dup or missing_in_file or extra_in_file)

    players, notes = [], {"few": [], "badpos": [], "noko": [], "dupno": [], "nogroup": [], "nomgr": []}
    counts = {}
    for st in src_teams:
        t = matched.get(st["en"])
        if not t:
            continue
        if not st["manager"]:
            notes["nomgr"].append(t["id"])
        counts[t["id"]] = len(st["rows"])
        if len(st["rows"]) < MIN_SQUAD:
            notes["few"].append((t["id"], len(st["rows"])))
        seen = {}
        for r in st["rows"]:
            tokens = [x.strip() for x in r["pos"].split("/") if x.strip()]
            bad = [x for x in tokens if x not in LEGEND]
            if bad:
                notes["badpos"].append((t["id"], r["no"], r["name"], r["pos"], bad))
            group = next((LEGEND[x] for x in tokens if x in LEGEND), None)
            if group is None:
                notes["nogroup"].append((t["id"], r["no"], r["name"], r["pos"]))
            if not r["ko"]:
                notes["noko"].append((t["id"], r["no"], r["name"]))
            seen[r["no"]] = seen.get(r["no"], 0) + 1
            n = seen[r["no"]]
            pid = f"epl-{t['id']}-{r['no']}" + (f"-{n}" if n > 1 else "")
            if n > 1:
                notes["dupno"].append((t["id"], r["no"], r["name"]))
            players.append({
                "id": pid, "teamId": t["id"], "name": r["name"], "ko": r["ko"] or None,
                "no": r["no"], "positions": tokens, "pos": group,
            })

    print("\n[3] 이상한 부분")
    print(f"  선수 {MIN_SQUAD}명 미만 팀: {notes['few'] or '없음'}")
    print(f"  범례에 없는 세부 포지션 표기: {len(notes['badpos'])}건")
    for x in notes["badpos"]:
        print(f"    {x}")
    print(f"  포지션 그룹을 정할 수 없는 선수: {notes['nogroup'] or '없음'}")
    print(f"  한글 표기가 빈 선수: {len(notes['noko'])}건")
    for x in notes["noko"]:
        print(f"    {x}")
    print(f"  같은 팀 등번호 중복: {notes['dupno'] or '없음'}")
    print(f"  감독 없음: {notes['nomgr'] or '없음'}")

    print("\n팀별 선수 수")
    for st in src_teams:
        t = matched.get(st["en"])
        if t:
            print(f"  {t['id']}: {counts[t['id']]}명")
    print(f"전체 선수 수: {len(players)}명")

    if not write:
        print("\n(점검만 했어요. 파일은 바꾸지 않았어요.)")
        return
    if problems:
        raise SystemExit("\n팀 매칭에 문제가 있어 파일을 쓰지 않았어요. 위 [1] 목록을 확인해 주세요.")

    # players.js
    for p in players:
        if p["ko"] is None:
            del p["ko"]
    body = json.dumps(players, ensure_ascii=False, separators=(",", ":"))
    PLAYERS_JS.write_text(
        "// 자동 생성 파일 (tools/import_squad_md.py). 직접 고치지 마세요.\n"
        "// 출처: 사용자 제공 명단 파일(tools/source/epl_2026_27_20.md, 기준일 미상). 선수단 정보는 참고용이에요.\n"
        "// 필드: id, teamId, name(영문), ko(한글, 없으면 생략), no(등번호), positions(세부 포지션 목록), pos(GK|DF|MF|FW)\n"
        "window.DATA = window.DATA || {};\nwindow.DATA.epl = window.DATA.epl || {};\n"
        f"window.DATA.epl.players = {body};\n",
        encoding="utf-8",
    )
    # teams.js: 2026-27 팀에 manager 필드 추가 (name=한글, en=영문, 파일에 적힌 그대로)
    mgr = {}
    for st in src_teams:
        t = matched[st["en"]]
        mgr[t["id"]] = st["manager"]
    for t in teams:
        if t["id"] in mgr and mgr[t["id"]]:
            t["manager"] = mgr[t["id"]]
    new_body = json.dumps(teams, ensure_ascii=False, separators=(",", ":"))
    new_text = re.sub(r"(window\.DATA\.epl\.teams = )\[.*\](;)", lambda m: m.group(1) + new_body + m.group(2), teams_text, flags=re.S)
    new_text = new_text.replace("// 자동 생성 파일 (tools/fetch_epl.py). 직접 고치지 마세요.",
                                "// 자동 생성 파일 (tools/fetch_epl.py). manager 필드는 tools/import_squad_md.py가 추가해요. 직접 고치지 마세요.")
    TEAMS_JS.write_text(new_text, encoding="utf-8")
    print("\nplayers.js, teams.js를 썼어요.")


if __name__ == "__main__":
    main()
