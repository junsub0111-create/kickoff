# -*- coding: utf-8 -*-
"""assets/kits/ 안의 유니폼 이미지를 훑어 data/epl/kit_images.js를 만든다 (개발용, 배포물 아님).

파일 이름 규칙:  assets/kits/<팀id>/<시즌>-<종류>-<면>.<확장자>
    예) assets/kits/liverpool/2024-25-home-front.png
        assets/kits/liverpool/2024-25-home-back.png
    종류: home | away | third      면: front | back      확장자: png jpg jpeg webp svg

실행:  python -X utf8 -I tools/make_kit_image_index.py
결과:  data/epl/kit_images.js, 그리고 아직 비어 있는 칸 요약(마지막 줄들)
이미지를 넣거나 지울 때마다 다시 실행한다. 코드는 이미지를 내려받거나 그리지 않고, 폴더에 넣어 둔 파일만 쓴다.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KITS = ROOT / "assets" / "kits"
OUT = ROOT / "data" / "epl" / "kit_images.js"
SEASONS = ["2026-27"]   # 사용자 결정(2026-11-27): 현재 시즌만 쓴다
KINDS = ["home", "away"]   # 사용자 결정(2026-12-04): 일단 서드는 쓰지 않는다 (third 파일이 있어도 목록에는 들어가지만 화면에서 숨긴다)
EXT = {".png", ".jpg", ".jpeg", ".webp", ".svg"}
# 시즌 표기는 생략해도 된다: home-front.png = 2026-27-home-front.png
PAT = re.compile(r"^(?:(\d{4}-\d{2})-)?(home|away|third)-(front|back)$")


def team_ids():
    text = (ROOT / "data" / "epl" / "teams.js").read_text(encoding="utf-8")
    teams = json.loads(re.search(r"teams = (\[.*\]);", text, re.S).group(1))
    return [t["id"] for t in teams if t.get("current")]


def main():
    ids = team_ids()
    out, bad = {}, []
    if KITS.exists():
        for f in sorted(KITS.glob("*/*")):
            if f.suffix.lower() not in EXT:
                continue
            m = PAT.match(f.stem)
            tid = f.parent.name
            season = (m.group(1) if m else None) or SEASONS[0]
            if not m or tid not in ids or season not in SEASONS:
                bad.append(str(f.relative_to(ROOT)))
                continue
            out.setdefault(tid, {}).setdefault(season, {}).setdefault(m.group(2), {})[m.group(3)] = \
                "assets/kits/%s/%s" % (tid, f.name)
    body = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    OUT.write_text(
        "// 자동 생성 파일 (tools/make_kit_image_index.py). 직접 고치지 마세요.\n"
        "// assets/kits/<팀id>/<시즌>-<종류>-<front|back>.<확장자> 파일 목록이에요. 파일이 없는 칸은 색상 일러스트로 대신 보여요.\n"
        "window.DATA = window.DATA || {};\nwindow.DATA.epl = window.DATA.epl || {};\n"
        "window.DATA.epl.kitImages = %s;\n" % body, encoding="utf-8")

    # 팀 폴더를 미리 만들고, 아직 비어 있는 칸을 체크리스트로 남긴다
    lines = ["# 아직 없는 유니폼 사진 (2026-27)\n",
             "각 팀 폴더(assets/kits/<팀id>/)에 아래 이름으로 넣으면 돼요. 확장자는 png/jpg/jpeg/webp 아무거나 괜찮아요.",
             "넣은 뒤 `python -X utf8 -I tools/make_kit_image_index.py`를 실행하세요.\n"]
    for tid in ids:
        (KITS / tid).mkdir(parents=True, exist_ok=True)
        have = out.get(tid, {}).get(SEASONS[0], {})
        missing = ["%s-%s" % (k, s) for k in KINDS for s in ("front", "back") if s not in have.get(k, {})]
        lines.append("- %s: %s" % (tid, ", ".join(missing) if missing else "모두 있음"))
    (KITS / "_필요한_사진.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

    total = len(ids) * len(SEASONS) * len(KINDS) * 2
    have = sum(1 for t in out.values() for s in t.values() for k in s.values() for _ in k)
    print("이미지 %d장 등록 (전체 칸 %d개 중)" % (have, total))
    if bad:
        print("규칙에 맞지 않아 건너뛴 파일 %d개:" % len(bad))
        for b in bad:
            print("  ", b)
    print("\n팀별 등록 현황 (앞면/뒷면 장 수, 최대 30장)")
    for tid in ids:
        n = sum(len(k) for s in out.get(tid, {}).values() for k in s.values())
        print("  %-26s %2d장" % (tid, n))


if __name__ == "__main__":
    main()
