# -*- coding: utf-8 -*-
"""현재 시즌 일정·결과를 갱신하고 예측 모델을 다시 학습한다 (개발·자동화용, 배포물 아님).

    PowerShell:  $env:FOOTBALL_DATA_KEY = "키"; python -X utf8 -I tools/update_all.py
    키 없이:     python -X utf8 -I tools/update_all.py --from-file inputs/epl-2026.json   (fixturedownload.com에서 받은 JSON)
GitHub Actions(.github/workflows/update-data.yml)도 같은 순서로 실행한다.

- tools/fetch_epl.py(openfootball)는 지난 시즌 초기 수집용이라 여기서 부르지 않는다.
  (실행하면 teams.js를 통째로 다시 써서 감독(manager) 필드가 사라진다.)
- tools/fetch_players.py는 사용자 제공 명단으로 만든 players.js를 덮어쓰므로 부르지 않는다.
"""
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def run(script, *args):
    print("== %s ==" % script)
    code = subprocess.call([sys.executable, "-X", "utf8", "-I", str(HERE / script)] + list(args))
    if code != 0:
        raise SystemExit("%s 실행에 실패했어요 (종료 코드 %d)" % (script, code))


if __name__ == "__main__":
    # --from-file 파일경로: API 대신 직접 내려받은 파일을 읽는다 (키 필요 없음)
    extra = ["--from-file", sys.argv[sys.argv.index("--from-file") + 1]] if "--from-file" in sys.argv else []
    run("update_results.py", *extra)
    run("train_model.py")
