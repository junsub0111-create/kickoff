// 승부 예측: data/model.js에 미리 학습해 둔 팀별 공격력/수비력으로 포아송 분포를 계산한다.
// 브라우저에서는 계산만 하고, 외부 호출은 하지 않는다. (학습은 tools/train_model.py)
//
// 사용법: Predict.match('epl', '홈팀id', '원정팀id')
//   -> { home, draw, away,        // 홈승/무/원정승 확률 (합 = 1)
//        xgHome, xgAway,          // 기대 득점
//        score: [h, a],           // 가장 나올 법한 스코어
//        known: { home, away } }  // false면 학습 데이터에 없는 팀(평균 팀으로 계산)
//   모델이 없으면 null
(function () {
  'use strict';

  function poissonRow(lambda, max) {
    var row = [Math.exp(-lambda)];
    for (var k = 1; k <= max; k++) row.push(row[k - 1] * lambda / k);
    return row;
  }

  function getModel(comp) {
    return (window.DATA && window.DATA.model && window.DATA.model[comp]) || null;
  }

  function match(comp, homeId, awayId) {
    var m = getModel(comp);
    if (!m) return null;
    var h = m.teams[homeId], a = m.teams[awayId];
    var ah = h ? h.att : 0, dh = h ? h.def : 0;
    var aa = a ? a.att : 0, da = a ? a.def : 0;

    var xgHome = Math.exp(m.mu + m.home + ah - da);
    var xgAway = Math.exp(m.mu + aa - dh);
    var max = m.maxGoals || 10;
    var ph = poissonRow(xgHome, max), pa = poissonRow(xgAway, max);

    var pHome = 0, pDraw = 0, pAway = 0, best = -1, score = [1, 1];
    for (var i = 0; i <= max; i++) {
      for (var j = 0; j <= max; j++) {
        var p = ph[i] * pa[j];
        if (i > j) pHome += p; else if (i === j) pDraw += p; else pAway += p;
        if (p > best) { best = p; score = [i, j]; }
      }
    }
    var sum = pHome + pDraw + pAway; // 10골까지만 계산해서 생기는 아주 작은 오차를 보정
    return {
      home: pHome / sum, draw: pDraw / sum, away: pAway / sum,
      xgHome: xgHome, xgAway: xgAway,
      score: score,
      known: { home: !!h, away: !!a }
    };
  }

  // 팀 능력치 (상세 화면의 "왜 이렇게 예측했는지" 문구용)
  function team(comp, id) {
    var m = getModel(comp);
    return m && m.teams[id] ? m.teams[id] : null;
  }

  // "왜 이렇게 예측했는지" 한 줄. 네 가지 요소(홈 공격/수비, 원정 공격/수비) 중
  // 차이가 큰 두 가지를 골라 말한다. 예: "홈 팀 공격력이 높고 원정 팀 수비력이 낮아요"
  // 반환: { text, lowData } (lowData: 과거 기록이 적은 팀이 있음)
  var MIN_GAMES = 30; // 이보다 적게 학습한 팀은 값이 불안정하다고 안내
  function explain(comp, homeId, awayId) {
    var h = team(comp, homeId), a = team(comp, awayId);
    var lowData = !h || !a || h.n < MIN_GAMES || a.n < MIN_GAMES;
    var terms = [
      { v: h ? h.att : 0, side: '홈 팀', what: '공격력', hi: '높', lo: '낮' },
      { v: a ? a.def : 0, side: '원정 팀', what: '수비력', hi: '높', lo: '낮' },
      { v: a ? a.att : 0, side: '원정 팀', what: '공격력', hi: '높', lo: '낮' },
      { v: h ? h.def : 0, side: '홈 팀', what: '수비력', hi: '높', lo: '낮' }
    ].filter(function (t) { return Math.abs(t.v) >= 0.12; })
     .sort(function (x, y) { return Math.abs(y.v) - Math.abs(x.v); })
     .slice(0, 2);

    var text;
    function word(t) { return t.side + ' ' + t.what + '이 ' + (t.v > 0 ? t.hi : t.lo); }
    if (terms.length === 2 && terms[0].side === terms[1].side) {
      // 같은 팀의 공격력·수비력을 함께 말할 때는 팀 이름을 한 번만 쓴다
      var att = terms[0].what === '공격력' ? terms[0] : terms[1];
      var def = att === terms[0] ? terms[1] : terms[0];
      var lvl = function (t) { return t.v > 0 ? '높' : '낮'; };
      if ((att.v > 0) === (def.v > 0)) text = att.side + ' 공격력과 수비력이 모두 ' + lvl(att) + '아요.';
      else text = att.side + ' 공격력은 ' + lvl(att) + '지만 수비력은 ' + lvl(def) + '아요.';
    } else if (terms.length === 2) text = word(terms[0]) + '고 ' + word(terms[1]) + '아요.';
    else if (terms.length === 1) text = word(terms[0]) + '아요.';
    else text = '두 팀 전력이 비슷해서 홈 이점이 조금 반영됐어요.';
    if (lowData) text += ' 과거 기록이 적은 팀이 있어 예측이 덜 정확할 수 있어요.';
    return { text: text, lowData: lowData };
  }

  window.Predict = { match: match, team: team, model: getModel, explain: explain };
})();
