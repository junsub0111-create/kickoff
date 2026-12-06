# -*- coding: utf-8 -*-
"""받아 둔 후보 이미지에서 "옷만 있는 제품 사진"의 앞면/뒷면을 규칙으로 자동 고른다 (개발용).
결과: tools/source/kit_picks.json (적용 대상 팀만), tools/source/kit_report.md (나머지 팀과 이유)

선택 규칙 (눈으로 확인한 아스널 3벌의 값으로 기준을 맞췄다)
- 제품 사진 = 배경이 밝고 균일하며 좌우 대칭인 이미지: ringMean >= 220, ringStd <= 24, symDiff <= 15 (score_kit_images.ps1 점수).
  선수가 입은 사진·여러 장 모음·확대 사진은 이 기준에서 걸러진다. 가로 300px 미만도 제외.
- 앞면 = 글에서 첫 제품 사진. 뒷면 = 그 뒤의 제품 사진 중 앞면과 크기가 같은(오차 2%) 첫 이미지.
- 제목에 Leaked / Concept / Predicted / Mockup / Rumour / 27-28이 있는 글은 쓰지 않는다 (합성·미확정·다른 시즌).
- 한 글에 여러 벌이 같이 있는 경우(shared)는 어느 이미지가 어느 벌인지 알 수 없어 쓰지 않고 따로 보고한다.
- 적용 대상 팀 = 홈·어웨이·서드가 각각 별도 글이고 셋 다 앞면이 있는 팀. 그 밖의 팀은 보고서에만 적는다.
- tools/source/kit_picks_manual.json 에 적은 팀·종류는 눈으로 확인한 값이라 자동 선택이 덮어쓰지 않는다.
"""
import json
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CAND = ROOT / "tools" / "source" / "kit_candidates"
KINDS = ("home", "away")   # 사용자 결정(2026-12-04): 일단 서드는 쓰지 않는다
BAD_TITLE = ("leak", "concept", "predict", "mockup", "mock-up", "rumour", "rumor", "27-28")
MIN_MEAN, MAX_STD, MAX_SYM = 220, 24, 15


def clean(sc):
    return sc and sc["w"] >= 300 and sc["ringMean"] >= MIN_MEAN and sc["ringStd"] <= MAX_STD and sc["symDiff"] <= MAX_SYM


def loose(sc):
    """엄격한 기준에서 놓친 진짜 제품 사진(무늬가 큰 셔츠, 그림자가 있는 배경 등)을 위한 느슨한 기준."""
    return sc and sc["w"] >= 500 and sc["ringMean"] >= 215 and sc["ringStd"] <= 40 and sc["symDiff"] <= 22


def same(a, b):
    return abs(a["w"] - b["w"]) <= 0.02 * a["w"] and abs(a["h"] - b["h"]) <= 0.02 * a["h"]


def main():
    scores = json.loads((CAND / "_scores.json").read_text(encoding="utf-8-sig"))
    manual_f = ROOT / "tools" / "source" / "kit_picks_manual.json"
    manual = json.loads(manual_f.read_text(encoding="utf-8")) if manual_f.exists() else {}
    state, picks = {}, {}
    for tdir in sorted(p for p in CAND.iterdir() if p.is_dir()):
        tid = tdir.name
        mf = tdir / "_meta.json"
        if not mf.exists():
            continue
        meta = json.loads(mf.read_text(encoding="utf-8"))
        for kind in KINDS:
            m = meta.get(kind)
            if kind in manual.get(tid, {}):
                state[(tid, kind)] = ("ok", manual[tid][kind], "직접 확인")
                continue
            if not m:
                state[(tid, kind)] = ("none", {}, "모음 페이지에 26-27 글 주소가 없음")
                continue
            if m["shared"]:
                state[(tid, kind)] = ("shared", {}, "한 글에 여러 벌이 같이 있음: " + m["title"][:60])
                continue
            if any(w in m["title"].lower() for w in BAD_TITLE):
                state[(tid, kind)] = ("bad", {}, "합성·미확정·다른 시즌 글: " + m["title"][:60])
                continue
            files = [(f, scores.get(tid + "/" + f)) for f in m["files"]]
            strict = [(f, s) for f, s in files if clean(s)]
            relaxed = [(f, s) for f, s in files if loose(s)]   # 엄격 기준을 통과한 것도 포함
            used_loose = False
            if strict:
                front = strict[0]
            elif relaxed:
                front, used_loose = relaxed[0], True
            else:
                state[(tid, kind)] = ("nophoto", {}, "옷만 있는 제품 사진을 찾지 못함: " + m["title"][:60])
                continue
            after = lambda lst: [(f, s) for f, s in lst if f > front[0] and f != front[0]]
            back = next((f for f, s in after(strict) if same(front[1], s)), None)
            if not back:
                back = next((f for f, s in after(relaxed) if same(front[1], s)), None)
                used_loose = used_loose or bool(back)
            sel = {"front": front[0]}
            if back:
                sel["back"] = back
            state[(tid, kind)] = ("ok", sel, m["title"][:60] + (" [느슨한 기준]" if used_loose else ""))
    teams = sorted({t for t, _ in state})
    ready, report = [], []
    for t in teams:
        ks = [state[(t, k)] for k in KINDS]
        if all(s[0] == "ok" for s in ks):
            ready.append(t)
            picks[t] = {k: state[(t, k)][1] for k in KINDS}
    # 보고서
    full = [t for t in ready if all("back" in picks[t][k] for k in KINDS)]
    lines = ["# 유니폼 사진 자동 선택 보고\n",
             "적용 대상(홈·어웨이·서드가 각각 별도 글이고 제품 사진 앞면이 있는 팀): %d팀\n" % len(ready),
             "- 6장 모두 있음(%d팀): %s" % (len(full), ", ".join(full) or "없음"),
             "- 앞면만 있는 칸이 있는 팀: %s\n" % (", ".join(t for t in ready if t not in full) or "없음")]
    for t in ready:
        miss = [k for k in KINDS if "back" not in picks[t][k]]
        if miss:
            lines.append("  - %s: 뒷면 후보 없음 -> %s" % (t, ", ".join(miss)))
    lines.append("\n## 느슨한 기준으로 고른 칸 (엄격 기준에는 못 미쳐서 덜 확실함)\n")
    for t in teams:
        for k in KINDS:
            if state[(t, k)][0] == "ok" and "[느슨한 기준]" in state[(t, k)][2]:
                lines.append("- %s %s: %s" % (t, k, state[(t, k)][1]))
    lines.append("\n## 따로 보고: 한 글에 여러 벌이 같이 있는 팀 (홈+어웨이 등)\n")
    for t in teams:
        sh = [k for k in KINDS if state[(t, k)][0] == "shared"]
        if sh:
            lines.append("- %s: %s (%s)" % (t, "+".join(sh), state[(t, sh[0])][2]))
    lines.append("\n## 적용하지 않은 팀과 이유\n")
    for t in teams:
        if t in ready:
            continue
        lines.append("- **%s**" % t)
        for k in KINDS:
            s = state[(t, k)]
            lines.append("  - %s: %s" % (k, "OK" if s[0] == "ok" else s[2]))
    (ROOT / "tools" / "source" / "kit_report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    (ROOT / "tools" / "source" / "kit_picks.json").write_text(json.dumps(picks, ensure_ascii=False, indent=1), encoding="utf-8")
    print("적용 대상 %d팀 (6장 완비 %d팀)" % (len(ready), len(full)))
    print("6장 완비:", ", ".join(full) or "없음")
    print("앞면만 있는 칸이 있는 팀:", ", ".join(t for t in ready if t not in full) or "없음")
    print("적용 안 한 팀:", ", ".join(t for t in teams if t not in ready) or "없음")


if __name__ == "__main__":
    main()
