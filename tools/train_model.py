# -*- coding: utf-8 -*-
"""예측 모델 학습 스크립트 (개발 중 실행, 배포물에 포함되지 않음).

모델: 팀별 공격력(att)·수비력(def)과 홈 어드밴티지(home)를 쓰는 포아송 회귀.
    홈 기대 득점 = exp(mu + home + 공격[홈] - 수비[원정])
    원정 기대 득점 = exp(mu + 공격[원정] - 수비[홈])
    공격[팀, 시즌] = att[팀] (여러 시즌의 평균 실력) + atts[팀, 시즌] (그 시즌의 변화)
- 시즌 변화(atts/defs)는 이적·감독 교체 같은 시즌별 전력 변화를 잡는다.
  규제(reg_s)로 0 쪽으로 당기므로, 이번 시즌 경기가 적은 팀은 과거 실력에 가깝게,
  경기가 쌓일수록 이번 시즌 성적을 더 반영한다. (순위표는 같은 경기 결과의 요약이라
  결과를 직접 쓰는 이 방식이 순위를 따로 넣는 것과 같은 정보를 쓴다.)
- 최근 경기에 더 큰 가중치(반감기 half_life일).
- 표준 라이브러리만 쓴다 (설치 없이 실행).

실행: python -I tools/train_model.py
결과: data/model.js
경기 전 예측 기록(pre): 이번 시즌 끝난 경기마다 '그 경기 날 이전 결과만'으로 학습한 모델의 예측을 남긴다.
      앱은 이것으로 AI 예측 적중률을 보여 준다(이미 결과를 본 최종 모델로 지난 경기를 맞히는 건 반칙이라서).
      한 번 계산한 경기는 다음 실행 때 그대로 재사용한다(그 경기 전 데이터는 바뀌지 않으므로).
검증: 학습에서 최근 경기를 빼고(시간 순서 유지, 구간마다 다시 학습) 예측한 뒤,
      '시즌 변화 없는 모델', '항상 홈승', '과거 비율만 쓰는 예측'과 비교한다.
"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COMP = "epl"
MAX_GOALS = 10
ITERS = 220
LR = 0.08
REG = 0.01  # 팀 평균 실력의 규제 (4단계에서 고른 값)


# ---------- 데이터 읽기 ----------
def load_js(path, key):
    text = path.read_text(encoding="utf-8")
    return json.loads(text.split(key + " = ", 1)[1].rstrip().rstrip(";"))


def day_number(utc):
    y, m, d = int(utc[:4]), int(utc[5:7]), int(utc[8:10])
    a = (14 - m) // 12
    yy, mm = y + 4800 - a, m + 12 * a - 3
    return d + (153 * mm + 2) // 5 + 365 * yy + yy // 4 - yy // 100 + yy // 400


# ---------- 모델 학습 ----------
def fit(matches, team_ids, half_life, reg_s):
    """matches: [(일수, 홈, 원정, 홈골, 원정골, 시즌)]. reg_s가 None이면 시즌 변화 없이 학습."""
    idx = {t: i for i, t in enumerate(team_ids)}
    n = len(team_ids)
    ref = max(m[0] for m in matches)

    ts = {}  # (팀, 시즌) -> 번호
    if reg_s is not None:
        for _, h, a, _, _, s in matches:
            for t in (h, a):
                ts.setdefault((t, s), len(ts))
    k = len(ts)

    data = []
    for day, h, a, hg, ag, s in matches:
        w = 0.5 ** ((ref - day) / half_life)
        hs = ts.get((h, s), -1)
        as_ = ts.get((a, s), -1)
        data.append((idx[h], idx[a], hg, ag, w, hs, as_))
    sw = sum(d[4] for d in data)

    P = 2 + 2 * n + 2 * k
    A, D, AS, DS = 2, 2 + n, 2 + 2 * n, 2 + 2 * n + k
    cur = [0.0] * P
    cur[0] = math.log(sum(m[3] + m[4] for m in matches) / (2.0 * len(matches)))
    cur[1] = 0.25
    mom, var = [0.0] * P, [0.0] * P

    for it in range(1, ITERS + 1):
        g = [0.0] * P
        mu, home = cur[0], cur[1]
        for hi, ai, hg, ag, w, hs, as_ in data:
            ah = cur[A + hi] + (cur[AS + hs] if hs >= 0 else 0.0)
            dh = cur[D + hi] + (cur[DS + hs] if hs >= 0 else 0.0)
            aa = cur[A + ai] + (cur[AS + as_] if as_ >= 0 else 0.0)
            da = cur[D + ai] + (cur[DS + as_] if as_ >= 0 else 0.0)
            lh = math.exp(mu + home + ah - da)
            la = math.exp(mu + aa - dh)
            rh, ra = w * (hg - lh), w * (ag - la)
            g[0] += rh + ra
            g[1] += rh
            g[A + hi] += rh
            g[D + ai] -= rh
            g[A + ai] += ra
            g[D + hi] -= ra
            if hs >= 0:
                g[AS + hs] += rh
                g[DS + hs] -= ra
            if as_ >= 0:
                g[AS + as_] += ra
                g[DS + as_] -= rh
        for i in range(P):
            g[i] /= sw
        for i in range(n):
            g[A + i] -= REG * cur[A + i]
            g[D + i] -= REG * cur[D + i]
        for i in range(k):
            g[AS + i] -= reg_s * cur[AS + i]
            g[DS + i] -= reg_s * cur[DS + i]
        b1, b2 = 0.9, 0.999
        for i in range(P):
            mom[i] = b1 * mom[i] + (1 - b1) * g[i]
            var[i] = b2 * var[i] + (1 - b2) * g[i] * g[i]
            mh = mom[i] / (1 - b1 ** it)
            vh = var[i] / (1 - b2 ** it)
            cur[i] += LR * mh / (math.sqrt(vh) + 1e-8)

    return {"mu": cur[0], "home": cur[1],
            "att": {t: cur[A + i] for t, i in idx.items()},
            "def": {t: cur[D + i] for t, i in idx.items()},
            "atts": {key: cur[AS + j] for key, j in ts.items()},
            "defs": {key: cur[DS + j] for key, j in ts.items()}}


def strength(params, t, season):
    """그 시즌의 (공격, 수비). 학습에 없는 팀/시즌은 0(평균)으로 취급."""
    key = (t, season)
    return (params["att"].get(t, 0.0) + params["atts"].get(key, 0.0),
            params["def"].get(t, 0.0) + params["defs"].get(key, 0.0))


def poisson_probs(lh, la):
    ph = [math.exp(-lh) * lh ** k / math.factorial(k) for k in range(MAX_GOALS + 1)]
    pa = [math.exp(-la) * la ** k / math.factorial(k) for k in range(MAX_GOALS + 1)]
    home = draw = away = 0.0
    for i, x in enumerate(ph):
        for j, y in enumerate(pa):
            p = x * y
            if i > j:
                home += p
            elif i == j:
                draw += p
            else:
                away += p
    s = home + draw + away
    return home / s, draw / s, away / s


def predict(params, h, a, season):
    ah, dh = strength(params, h, season)
    aa, da = strength(params, a, season)
    lh = math.exp(params["mu"] + params["home"] + ah - da)
    la = math.exp(params["mu"] + aa - dh)
    return poisson_probs(lh, la)


def best_score(params, h, a, season):
    """가장 나올 법한 스코어 (앱의 예상 스코어와 같은 방식)."""
    ah, dh = strength(params, h, season)
    aa, da = strength(params, a, season)
    lh = math.exp(params["mu"] + params["home"] + ah - da)
    la = math.exp(params["mu"] + aa - dh)
    best, sc = -1.0, (1, 1)
    for i in range(MAX_GOALS + 1):
        for j in range(MAX_GOALS + 1):
            p = math.exp(-lh) * lh ** i / math.factorial(i) * math.exp(-la) * la ** j / math.factorial(j)
            if p > best:
                best, sc = p, (i, j)
    return sc


def pre_match(fin, rows, team_ids, latest, hl, reg_s, old):
    """이번 시즌 끝난 경기마다, 그 경기 날짜 이전 경기만으로 학습해 예측한 값 {id: [홈, 무, 원정, 예상홈골, 예상원정골]}."""
    out, todo = {}, {}
    for m, r in zip(fin, rows):
        if m["season"] != latest:
            continue
        if m["id"] in old:
            out[m["id"]] = old[m["id"]]
        else:
            todo.setdefault(r[0], []).append((m, r))
    for day in sorted(todo):
        train = [r for r in rows if r[0] < day]
        params = fit(train, team_ids, hl, reg_s)
        for m, r in todo[day]:
            ph, pd, pa = predict(params, r[1], r[2], r[5])
            sh, sa = best_score(params, r[1], r[2], r[5])
            out[m["id"]] = [round(ph, 4), round(pd, 4), round(pa, 4), sh, sa]
    print("경기 전 예측 기록: %d경기 (새로 계산 %d경기, 학습 %d번)" % (
        len(out), sum(len(v) for v in todo.values()), len(todo)))
    return out


# ---------- 평가 ----------
def outcome(hg, ag):
    return 0 if hg > ag else (1 if hg == ag else 2)


def score_probs(rows):
    acc = ll = br = 0.0
    for p, o in rows:
        pred = max(range(3), key=lambda i: p[i])
        acc += (pred == o)
        ll += -math.log(max(p[o], 1e-12))
        br += sum((p[i] - (1.0 if i == o else 0.0)) ** 2 for i in range(3))
    n = len(rows)
    return acc / n, ll / n, br / n


def walk_forward(all_matches, team_ids, start, block, half_life, reg_s):
    """start번째 경기부터 block개씩, 항상 '그 이전 경기만'으로 학습해 예측."""
    rows_model, rows_base, rows_home = [], [], []
    i = start
    while i < len(all_matches):
        train, test = all_matches[:i], all_matches[i:i + block]
        params = fit(train, team_ids, half_life, reg_s)
        cnt = [0, 0, 0]
        for m in train:
            cnt[outcome(m[3], m[4])] += 1
        base = [c / len(train) for c in cnt]
        for day, h, a, hg, ag, s in test:
            o = outcome(hg, ag)
            rows_model.append((predict(params, h, a, s), o))
            rows_base.append((base, o))
            rows_home.append(o == 0)
        i += block
    return rows_model, rows_base, rows_home


def label(reg_s):
    return "시즌 변화 없음" if reg_s is None else "시즌 변화 규제 %.2f" % reg_s


def main():
    d = ROOT / "data" / COMP
    teams = load_js(d / "teams.js", "teams")
    matches = load_js(d / "matches.js", "matches")
    fin = sorted((m for m in matches if m["status"] == "finished" and m["score"]),
                 key=lambda m: m["utc"])
    rows = [(day_number(m["utc"]), m["home"], m["away"], m["score"][0], m["score"][1], m["season"])
            for m in fin]
    team_ids = sorted({t["id"] for t in teams})
    latest = fin[-1]["season"]
    print("학습 가능한 끝난 경기: %d개 (%s ~ %s)" % (len(rows), fin[0]["utc"][:10], fin[-1]["utc"][:10]))

    n = len(rows)
    test_n = tune_n = 250
    tune_start = n - test_n - tune_n
    test_start = n - test_n

    # 1) 설정 고르기: 최종 검증 구간은 보지 않는다
    results = []
    print("\n[설정 고르기] 검증 구간: %s ~ %s" % (fin[tune_start]["utc"][:10], fin[test_start - 1]["utc"][:10]))
    for hl in (365, 730):
        for rs in (None, 0.3, 0.1, 0.03):
            rm, _, _ = walk_forward(rows[:test_start], team_ids, tune_start, 125, hl, rs)
            acc, ll, _ = score_probs(rm)
            print("  반감기 %4d일, %-16s -> 로그손실 %.4f 정확도 %.1f%%" % (hl, label(rs), ll, acc * 100))
            results.append((ll, hl, rs))
    best = min(results, key=lambda r: r[0])
    best_old = min((r for r in results if r[2] is None), key=lambda r: r[0])
    _, hl, reg_s = best
    print("선택: 반감기 %d일, %s" % (hl, label(reg_s)))

    # 2) 최종 검증: 가장 최근 경기를 학습에서 빼고 시간 순서대로 예측
    rm, rb, rh = walk_forward(rows, team_ids, test_start, 50, hl, reg_s)
    acc, ll, br = score_probs(rm)
    ro, _, _ = walk_forward(rows, team_ids, test_start, 50, best_old[1], None)
    oacc, oll, obr = score_probs(ro)
    bacc, bll, bbr = score_probs(rb)
    hacc = sum(rh) / len(rh)
    print("\n[최종 검증] 최근 %d경기 (%s ~ %s), 50경기씩 다시 학습하며 예측" % (
        len(rm), fin[test_start]["utc"][:10], fin[-1]["utc"][:10]))
    print("  %-22s 정확도 %5.1f%%  로그손실 %.4f  브라이어 %.4f" % ("시즌 변화 포함 모델", acc * 100, ll, br))
    print("  %-22s 정확도 %5.1f%%  로그손실 %.4f  브라이어 %.4f" % ("시즌 변화 없는 모델", oacc * 100, oll, obr))
    print("  %-22s 정확도 %5.1f%%  로그손실 %.4f  브라이어 %.4f" % ("과거 비율만 쓰는 예측", bacc * 100, bll, bbr))
    print("  %-22s 정확도 %5.1f%%" % ("항상 홈승", hacc * 100))
    # 이번 시즌 경기만 따로 (시즌 변화가 가장 필요한 구간)
    cur_idx = [i for i, r in enumerate(rows[test_start:]) if r[5] == latest]
    if cur_idx:
        _, l1, _ = score_probs([rm[i] for i in cur_idx])
        _, l0, _ = score_probs([ro[i] for i in cur_idx])
        print("  이번 시즌(%s) 경기 %d개만: 로그손실 시즌 변화 포함 %.4f / 없음 %.4f" % (latest, len(cur_idx), l1, l0))

    # 참고: 시즌 변화 규제별 최종 검증 결과 (설정 선택에는 쓰지 않는다)
    print("\n[참고] 시즌 변화 규제별 최종 검증 (반감기 %d일)" % hl)
    for rs in (None, 0.3, 0.1, 0.03):
        r2, _, _ = walk_forward(rows, team_ids, test_start, 50, hl, rs)
        a2, l2, _ = score_probs(r2)
        print("  %-16s 정확도 %5.1f%%  로그손실 %.4f" % (label(rs), a2 * 100, l2))

    # 3) 이번 시즌 경기 전 예측 기록 (예전에 계산한 것은 재사용)
    old_pre = {}
    try:
        old_pre = load_js(ROOT / "data" / "model.js", "window.DATA.model")[COMP].get("pre", {})
    except (OSError, ValueError, KeyError, IndexError):
        pass
    pre = pre_match(fin, rows, team_ids, latest, hl, reg_s, old_pre)

    # 4) 전체 경기로 최종 학습 후 저장 (가장 최근 시즌 기준 능력치)
    final = fit(rows, team_ids, hl, reg_s)
    cnt, cur_cnt = {}, {}
    for r in rows:
        for t in (r[1], r[2]):
            cnt[t] = cnt.get(t, 0) + 1
            if r[5] == latest:
                cur_cnt[t] = cur_cnt.get(t, 0) + 1
    tm = {}
    for t in team_ids:
        if t in cnt:
            a_, d_ = strength(final, t, latest)
            tm[t] = {"att": round(a_, 4), "def": round(d_, 4), "n": cnt[t], "nCur": cur_cnt.get(t, 0)}
    out = {
        "mu": round(final["mu"], 4), "home": round(final["home"], 4),
        "trainedUntil": fin[-1]["utc"], "season": latest, "matches": len(rows),
        "halfLifeDays": hl, "reg": REG, "regSeason": reg_s, "maxGoals": MAX_GOALS,
        "validation": {"matches": len(rm), "accuracy": round(acc, 4), "logLoss": round(ll, 4),
                       "noSeasonLogLoss": round(oll, 4),
                       "baseAccuracy": round(hacc, 4), "baseLogLoss": round(bll, 4)},
        "teams": tm,
        "pre": pre,
    }
    text = json.dumps({COMP: out}, ensure_ascii=False, separators=(",", ":"))
    (ROOT / "data" / "model.js").write_text(
        "// 자동 생성 파일 (tools/train_model.py). 직접 고치지 마세요.\n"
        "// 팀별 공격력(att)·수비력(def): 클수록 좋음. 0이 리그 평균. 가장 최근 시즌 변화까지 반영한 값.\n"
        "// n: 학습에 쓴 경기 수, nCur: 그중 이번 시즌 경기 수\n"
        "// pre: 이번 시즌 끝난 경기의 경기 전 예측 {경기id: [홈승, 무, 원정승 확률, 예상 홈골, 예상 원정골]} (그 날 이전 결과만으로 학습)\n"
        "window.DATA = window.DATA || {};\n"
        "window.DATA.model = %s;\n" % text, encoding="utf-8")
    print("\ndata/model.js 저장 완료 (학습 경기 %d개)" % len(rows))
    print("현재 시즌 팀별 경기 수/종합: ")
    cur_teams = [t["id"] for t in teams if t["current"]]
    for t in sorted(cur_teams, key=lambda t: -(tm[t]["att"] + tm[t]["def"]) if t in tm else 0):
        if t in tm:
            print("  %-26s 이번 시즌 %2d경기 / 전체 %2d경기  att %+.2f def %+.2f 종합 %+.2f" % (
                t, tm[t]["nCur"], tm[t]["n"], tm[t]["att"], tm[t]["def"], tm[t]["att"] + tm[t]["def"]))


if __name__ == "__main__":
    main()
