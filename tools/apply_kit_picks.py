# -*- coding: utf-8 -*-
"""눈으로 확인해서 고른 유니폼 사진만 assets/kits/ 에 복사한다 (개발용).

tools/source/kit_picks.json 형식:
  { "arsenal": { "home": {"front": "home-01.jpg", "back": "home-03.jpg"}, "away": {...}, "third": {...} } }
파일 이름은 tools/source/kit_candidates/<팀id>/ 안의 후보 파일 이름이다.
복사 위치: assets/kits/<팀id>/2026-27-<종류>-<front|back>.<확장자>  (그 뒤 make_kit_image_index.py를 자동 실행)

    python -X utf8 -I tools/apply_kit_picks.py
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEASON = "2026-27"


def main():
    picks = json.loads((ROOT / "tools" / "source" / "kit_picks.json").read_text(encoding="utf-8"))
    n = 0
    for team, kinds in picks.items():
        for kind, sides in kinds.items():
            for side, fn in sides.items():
                src = ROOT / "tools" / "source" / "kit_candidates" / team / fn
                if not src.exists():
                    print("없는 후보 파일:", team, kind, side, fn)
                    continue
                dst = ROOT / "assets" / "kits" / team / ("%s-%s-%s%s" % (SEASON, kind, side, src.suffix.lower()))
                dst.parent.mkdir(parents=True, exist_ok=True)
                for old in dst.parent.glob("%s-%s-%s.*" % (SEASON, kind, side)):
                    old.unlink()
                shutil.copyfile(src, dst)
                n += 1
    print("사진 %d장을 assets/kits/에 복사했어요" % n)
    subprocess.call([sys.executable, "-X", "utf8", "-I", str(ROOT / "tools" / "make_kit_image_index.py")])


if __name__ == "__main__":
    main()
