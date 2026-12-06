# -*- coding: utf-8 -*-
"""팀 마크 파일 목록 만들기 (개발용).

assets/crests/ 폴더에 팀 id와 같은 이름의 파일을 넣고 이 스크립트를 실행하면
data/crests.js가 만들어진다. 파일이 있는 팀만 앱에서 마크가 보이고, 없는 팀은 색 뱃지로 보인다.
    예) assets/crests/liverpool.svg, assets/crests/manchester-city.png
지원 형식: svg, png, webp, jpg
실행: python -X utf8 -I tools/make_crest_index.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CRESTS = ROOT / "assets" / "crests"
EXT = (".svg", ".png", ".webp", ".jpg", ".jpeg")


def load_teams():
    ids = {}
    for f in (ROOT / "data").glob("*/teams.js"):
        text = f.read_text(encoding="utf-8")
        for t in json.loads(text.split("teams = ", 1)[1].rstrip().rstrip(";")):
            ids[t["id"]] = t
    return ids


def main():
    CRESTS.mkdir(parents=True, exist_ok=True)
    teams = load_teams()
    found = {}
    for f in sorted(CRESTS.iterdir()):
        if f.suffix.lower() in EXT:
            found[f.stem] = "assets/crests/" + f.name
    unknown = sorted(k for k in found if k not in teams)
    found = {k: v for k, v in found.items() if k in teams}
    (ROOT / "data" / "crests.js").write_text(
        "// 자동 생성 파일 (tools/make_crest_index.py). 직접 고치지 마세요.\n"
        "window.DATA = window.DATA || {};\n"
        "window.DATA.crests = %s;\n" % json.dumps(found, ensure_ascii=False, indent=1), encoding="utf-8")
    current = [t for t in teams.values() if t.get("current")]
    have_cur = sum(1 for t in current if t["id"] in found)
    print("이번 시즌 팀 마크: %d / %d팀" % (have_cur, len(current)))
    print("(지난 시즌에만 나온 팀 %d팀 포함 전체 %d팀 중 %d팀에 파일 있음)" % (
        len(teams) - len(current), len(teams), len(found)))
    if unknown:
        print("팀 id와 맞지 않아 무시한 파일:", ", ".join(unknown))
    missing = [t["id"] for t in current if t["id"] not in found]
    if missing:
        print("이번 시즌 팀 중 마크 파일이 없는 팀(색 뱃지로 표시):")
        for t in current:
            if t["id"] in missing:
                print("  %s.svg 또는 .png   (%s)" % (t["id"], t["name"]))


if __name__ == "__main__":
    main()
