// 게임 탭: 미니 축구 게임 (테크모 월드컵 스타일의 경기 방식, 7대7)
// - 예정 경기 → 응원 팀 → 우리 팀 선수 7명(골키퍼 1명 필수, 나머지 포지션 자유, 자동 구성 버튼) → 난이도를 고르고 2분 경기를 한다. 상대 선수단은 컴퓨터가 정한다.
// - 내 팀은 전부 내가 조종한다: 공을 가진 선수를 조종하고, 패스하면 받는 선수로 넘어간다. 나머지 선수는 AI가 움직인다.
// - 세로로 긴 경기장을 카메라가 공을 따라 스크롤하고, 도트(저해상도) 그래픽으로 그린다. 선수 얼굴·엠블럼·사진·원작 이미지는 쓰지 않는다.
// - 경기 방식: 조종 선수 자동 교체(패스 받는 선수·공에 가까운 선수), 슛 버튼 길게 누르면 세게(아주 세게 누르면 공이 뜸),
//   수비 때 슛 버튼은 슬라이딩 태클, 스로인·골킥·코너킥, 골키퍼 선방. PC: 방향키 이동, D 슛, S 패스.
// - AI: 조종하지 않는 선수는 "공 쫓기·위치 지키기·패스·슛·압박·드리블" 행동에 점수를 매겨 고른다.
// - 외부 호출 없음. canvas 2D만 쓴다.
(function () {
  'use strict';

  var KC = window.KC;
  var esc = KC.esc;
  var root = document.getElementById('view-game');
  if (!root || !KC) return;

  var COMP = 'epl';
  var BEST_KEY = 'kickoff.game.best.v1';
  var DIFF_KEY = 'kickoff.game.diff.v1';
  var PEN_KEY = 'kickoff.game.pen.v1', MODE_KEY = 'kickoff.game.mode.v1', VIEW_KEY = 'kickoff.game.view.v1';
  var POS_KO = { GK: '골키퍼', DF: '수비수', MF: '미드필더', FW: '공격수' };

  // ---------- 경기장 (게임 픽셀 단위). 내 팀은 아래(y=PH)에서 위(y=0) 골대를 공격한다 ----------
  var PW = 170, PH = 400, GOALW = 46, GOALD = 9, GH = 9;     // 폭, 길이, 골대 폭·깊이·높이 (경기장 폭은 120→170, 골대 폭은 32→40→46으로 키움)
  var PENW = 100, PEND = 30, CIRC = 15, GAREA = 52;
  var UR = 4.5, PICK = 6.2;                                   // 선수 반지름, 공 잡는 거리
  var MATCH_SECONDS = 120;
  var SQUAD_N = 7;                                            // 골키퍼 1명 + 필드 선수 6명 (수비·미드·공격은 자유)
  var LINE_D = { DF: 72, MF: 128, FW: 186 };                  // 포지션별 기본 위치: 자기 골라인에서의 거리
  var VIEW_MIN_W = PW + 40, VIEW_MIN_H = 220;                 // 화면에 최소로 보여 줄 가로·세로(게임 픽셀). 클수록 멀리서 보인다
  var AUTO_STYLES = { balance: { name: '균형형', n: { DF: 2, MF: 2, FW: 2 } }, attack: { name: '공격형', n: { DF: 1, MF: 2, FW: 3 } }, defend: { name: '수비형', n: { DF: 3, MF: 2, FW: 1 } } };
  var BASE_SPEED = 56;
  var DIFFS = {      // 난이도는 상대 팀에만 적용 (반응 지연·이동 속도·슛 정확도). 우리 팀 동료는 '보통'.
    easy: { name: '쉬움', react: 0.55, speed: 0.88, acc: 0.50 },
    normal: { name: '보통', react: 0.32, speed: 1.0, acc: 0.72 },
    hard: { name: '어려움', react: 0.16, speed: 1.1, acc: 0.92 }
  };

  var st = { d: null, upcoming: [], more: false, sel: { match: null, side: null, squad: [], pos: '' }, mode: 'match', view: 'auto', note: '', autoN: 0, diff: 'normal' };
  var g = null, els = null;

  // ---------- 작은 도구 ----------
  function rgb(h) { h = String(h || '#888888').replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function hex(c) { return '#' + c.map(function (v) { return ('0' + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2); }).join(''); }
  function shade(h, f) { var c = rgb(h); return hex(c.map(function (v) { return f < 0 ? v * (1 + f) : v + (255 - v) * f; })); }
  function colorDist(a, b) { var x = rgb(a), y = rgb(b); return Math.sqrt(Math.pow(x[0] - y[0], 2) + Math.pow(x[1] - y[1], 2) + Math.pow(x[2] - y[2], 2)); }
  function textOn(h) { var c = rgb(h); return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) > 150 ? '#111111' : '#ffffff'; }
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
  function norm(x, y) { var l = Math.sqrt(x * x + y * y) || 1; return { x: x / l, y: y / l }; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function pname(p) { return p.ko || p.name; }
  function shortName(p) { if (!p) return ''; var parts = pname(p).split(' '); return parts[parts.length - 1]; }   // 경기 화면용: 한국어 이름의 성(마지막 단어)
  function mmss(sec) { sec = Math.max(0, Math.ceil(sec)); return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2); }
  function rnd() { return Math.random(); }
  // 화면 모양: 폰(전체 화면) / PC(가운데 좁은 칸 + 키보드 안내). 자동이면 터치 기기는 폰, 넓은 마우스 화면은 PC.
  function isPc() {
    if (st.view === 'pc') return true;
    if (st.view === 'phone') return false;
    return !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) && window.innerWidth >= 700;
  }

  // ====================================================================
  // 1) 설정 화면: 경기 → 응원 팀 → 조종할 선수 → 난이도
  // ====================================================================
  function allPlayers() { return (window.DATA && window.DATA[COMP] && window.DATA[COMP].players) || []; }
  function teamOf(id) { return st.d.teams[id]; }
  function matchById(id) { return st.d.matches.filter(function (m) { return m.id === id; })[0] || null; }

  function matchBtn(m) {
    var h = teamOf(m.home), a = teamOf(m.away), on = st.sel.match === m.id;
    return '<li><button type="button" class="gm-pick' + (on ? ' on' : '') + '" data-gm-match="' + esc(m.id) + '" aria-pressed="' + on + '">' +
      '<span class="gm-pick-main"><strong>' + esc(h ? h.name : m.home) + ' vs ' + esc(a ? a.name : m.away) + '</strong>' +
      '<small>' + KC.shortLabel(KC.dateKey(Date.parse(m.utc))) + ' ' + KC.timeText(m.utc) + ' · ' + m.round + '라운드</small></span>' +
      '<span class="gm-dot" style="background:' + esc(h ? h.color : '#999') + '"></span>' +
      '<span class="gm-dot" style="background:' + esc(a ? a.color : '#999') + '"></span></button></li>';
  }

  // 경기장 배치 그림: 고른 선수가 경기에서 서게 될 위치 (위쪽이 상대 골대 방향)
  function miniPitch(picked, color) {
    var lay = layoutSquad(picked), cnt = {};
    lay.forEach(function (it) { cnt[it.group] = (cnt[it.group] || 0) + 1; });
    return '<div class="gm-mini" role="img" aria-label="경기장 배치 그림"><span class="gm-mini-goal top">상대 골대 ▲</span>' +
      '<div class="gm-mini-mid"></div>' + lay.map(function (it) {
        var top = (1 - (it.hd + 26) / 250) * 100, w = Math.min(34, 96 / cnt[it.group]);
        return '<div class="gm-mini-p" style="left:' + (it.hx / PW * 100) + '%;top:' + top + '%;width:' + w + '%">' +
          '<span class="gm-mini-dot" style="background:' + esc(color) + ';color:' + textOn(color) + '">' + (it.p.no != null ? it.p.no : '') + '</span>' +
          '<span class="gm-mini-name">' + esc(shortName(it.p)) + '</span></div>';
      }).join('') + '</div><p class="gm-note gm-mini-cap">위쪽이 상대 골대, 아래쪽이 우리 골대예요. 경기 시작 때 이 자리에 서요.</p>';
  }

  function renderSetup() {
    var s = st.sel, html = '', pen = st.mode === 'pen', N = need();
    html += '<div class="comp-chips gm-modes" role="group" aria-label="게임 종류">' + [['match', '⚽ 미니 축구'], ['pen', '🥅 승부차기']].map(function (c) {
      var on = st.mode === c[0];
      return '<button type="button" class="chip' + (on ? ' active' : '') + '" data-gm-mode="' + c[0] + '" aria-pressed="' + on + '">' + c[1] + '</button>';
    }).join('') + '</div>';
    html += '<div class="gm-viewrow"><span>화면 모양</span><div class="comp-chips" role="group" aria-label="화면 모양">' + [['auto', '자동'], ['phone', '📱 폰'], ['pc', '🖥 PC']].map(function (c) {
      var on = st.view === c[0];
      return '<button type="button" class="chip chip-sm' + (on ? ' active' : '') + '" data-gm-view="' + c[0] + '" aria-pressed="' + on + '">' + c[1] + '</button>';
    }).join('') + '</div></div>' + (st.view === 'auto' ? '<p class="gm-note">자동: 지금 화면은 <strong>' + (isPc() ? 'PC 모양' : '폰 모양') + '</strong>으로 보여 드려요. 마음에 안 들면 위에서 바꿔 보세요.</p>' : '');
    if (pen) html += '<div class="gm-intro"><h2>승부차기</h2><p>실제 승부차기와 같은 규칙이에요. 5번씩 번갈아 차고, 같으면 한 명씩 차는 서든데스로 가요. 우리 팀 키커 <strong>11명을 1번부터 11번 순서대로</strong> 정해요. 차는 차례에는 조준하고 타이밍에 맞춰 슛, 막는 차례에는 방향을 정해 다이빙해요.</p></div>';
    else html += '<div class="gm-intro"><h2>미니 축구 게임</h2><p>7대7(골키퍼 포함) · 2분 경기예요. 응원하는 팀의 선수 7명을 직접 골라 팀을 짜 보세요. 경기에서는 <strong>공을 가진 선수</strong>를 내가 조종하고, 패스하면 공을 받는 선수로 조종이 넘어가요. 나머지 선수는 자동으로 움직여요.</p></div>';

    var list = st.more ? st.upcoming : st.upcoming.slice(0, 8);
    html += '<section class="gm-sec"><h3>1. 경기 고르기</h3>';
    if (!st.upcoming.length) html += '<div class="empty"><p>예정된 경기가 없어요.</p></div>';
    else {
      html += '<ul class="gm-list">' + list.map(matchBtn).join('') + '</ul>';
      if (!st.more && st.upcoming.length > 8) html += '<button type="button" class="btn btn-ghost gm-more" id="gm-more">경기 더 보기</button>';
    }
    html += '</section>';

    var m = s.match ? matchById(s.match) : null;
    if (m) {
      var h = teamOf(m.home), a = teamOf(m.away);
      html += '<section class="gm-sec"><h3>2. 응원할 팀</h3><div class="gm-sides">' + ['home', 'away'].map(function (side) {
        var t = side === 'home' ? h : a, on = s.side === side;
        return '<button type="button" class="gm-pick' + (on ? ' on' : '') + '" data-gm-side="' + side + '" aria-pressed="' + on + '">' +
          '<span class="gm-dot" style="background:' + esc(t ? t.color : '#999') + '"></span><strong>' + esc(t ? t.name : m[side]) + '</strong><small>' + (side === 'home' ? '홈' : '원정') + '</small></button>';
      }).join('') + '</div></section>';
    }

    if (m && s.side) {
      var tid = m[s.side], t2 = teamOf(tid);
      var pl = allPlayers().filter(function (p) { return p.teamId === tid; })
        .sort(function (x, y) { return (x.no == null ? 999 : x.no) - (y.no == null ? 999 : y.no); });
      var chips = [['', '전체'], ['GK', '골키퍼'], ['DF', '수비수'], ['MF', '미드필더'], ['FW', '공격수']].map(function (c) {
        var on = s.pos === c[0];
        return '<button type="button" class="chip chip-sm' + (on ? ' active' : '') + '" data-gm-pos="' + c[0] + '" aria-pressed="' + on + '">' + c[1] + '</button>';
      }).join('');
      var bg = t2 ? t2.color : '#999';
      var byId = {}; pl.forEach(function (p) { byId[p.id] = p; });
      var picked = s.squad.map(function (id) { return byId[id]; }).filter(Boolean);
      var cnt = { GK: 0, DF: 0, MF: 0, FW: 0 }; picked.forEach(function (p) { cnt[p.pos]++; });
      html += '<section class="gm-sec"><h3>3. ' + (pen ? '키커 11명 순서 정하기' : '우리 팀 선수 7명 고르기') + ' (' + esc(t2 ? t2.name : tid) + ')</h3>' +
        (pen ? '<p class="gm-note">골키퍼 <strong>1명</strong>(다이빙을 맡는 선수)을 꼭 넣고, 눌러서 고른 순서가 키커 순서예요. 5번째까지가 중요하니 잘 차는 선수를 앞에 두세요. 순서는 ▲로 바꿀 수 있어요. 잘 모르겠다면 <strong>자동 구성</strong>을 눌러 보세요.</p>' :
          '<p class="gm-note">골키퍼는 <strong>꼭 1명</strong> 넣어야 해요. 수비·미드필더·공격수는 마음대로 6명을 고르면 돼요. 누가 누군지 모르겠다면 아래 <strong>자동 구성</strong>을 눌러 보세요.</p>');
      if (!pl.length) html += '<div class="empty"><p>이 팀의 선수 명단이 없어요.</p></div>';
      else {
        html += '<div class="gm-auto"><span class="gm-auto-t">자동 구성</span>' + (pen ? '<button type="button" class="btn btn-ghost gm-auto-b" data-gm-auto="pen">추천 순서</button>' : Object.keys(AUTO_STYLES).map(function (k) {
          return '<button type="button" class="btn btn-ghost gm-auto-b" data-gm-auto="' + k + '">' + AUTO_STYLES[k].name + '</button>';
        }).join('')) + '<button type="button" class="btn btn-ghost gm-auto-b" data-gm-clear="1"' + (picked.length ? '' : ' disabled') + '>모두 지우기</button></div>' +
          '<p class="gm-note">자동 구성은 이 기기 안에서 규칙으로 짜요. ' + (pen ? '공격수·미드필더·수비수 순으로 앞에 두고 골키퍼는 마지막에 둬요. ' : '포지션 균형과 등번호를 보고 고르며, ') + '실제 주전과는 다를 수 있어요.' + (pen ? '' : ' 누를 때마다 조금씩 달라져요.') + '</p>';
        html += '<div class="gm-squadbox" aria-live="polite"><div class="gm-squadhead"><strong>' + (pen ? '키커 순서 ' : '내 선수단 ') + picked.length + '/' + N + '</strong>' +
          '<span>골키퍼 ' + cnt.GK + '/1 · 수비 ' + cnt.DF + ' · 미드 ' + cnt.MF + ' · 공격 ' + cnt.FW + '</span></div>';
        if (!pen && cnt.GK === 1 && picked.length > 1) html += miniPitch(picked, bg);
        else if (!pen && picked.length) html += '<p class="gm-note">골키퍼를 넣으면 경기장 배치 그림이 나타나요.</p>';
        if (picked.length && pen) html += '<ol class="gm-order">' + picked.map(function (p, i) {
          return '<li><span class="gm-order-n">' + (i + 1) + '번</span><span class="gm-order-name">' + esc(pname(p)) + ' <small>' + (POS_KO[p.pos] || '') + '</small></span>' +
            '<button type="button" class="gm-mini-btn" data-gm-up="' + esc(p.id) + '" aria-label="' + esc(pname(p)) + ' 순서 올리기"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
            '<button type="button" class="gm-mini-btn" data-gm-player="' + esc(p.id) + '" aria-label="' + esc(pname(p)) + ' 빼기">✕</button></li>';
        }).join('') + '</ol>';
        else if (picked.length) html += '<div class="gm-chosen">' + picked.map(function (p) {
          return '<button type="button" class="gm-chip" data-gm-player="' + esc(p.id) + '" aria-label="' + esc(pname(p)) + ' 빼기"><span class="gm-chip-pos">' + (p.pos === 'GK' ? 'GK' : p.pos === 'DF' ? '수' : p.pos === 'MF' ? '미' : '공') + '</span>' + esc(pname(p)) + ' ✕</button>';
        }).join('') + '</div>';
        else html += '<p class="gm-empty-squad">아직 아무도 고르지 않았어요. 아래 목록에서 눌러 고르거나 자동 구성을 눌러 주세요.</p>';
        if (st.note) html += '<p class="gm-warn" role="alert">' + esc(st.note) + '</p>';
        html += '</div>';
        html += '<div class="comp-chips" role="group" aria-label="포지션">' + chips + '</div>';
        var shown = pl.filter(function (p) { return !s.pos || p.pos === s.pos; });
        html += '<ul class="gm-list">' + shown.map(function (p) {
          var on = s.squad.indexOf(p.id) >= 0;
          return '<li><button type="button" class="gm-pick' + (on ? ' on' : '') + '" data-gm-player="' + esc(p.id) + '" aria-pressed="' + on + '">' +
            '<span class="gm-num" style="background:' + esc(bg) + ';color:' + textOn(bg) + '">' + (p.no != null ? p.no : '-') + '</span>' +
            '<span class="gm-pick-main"><strong>' + esc(pname(p)) + '</strong><small>' + (p.ko ? esc(p.name) + ' · ' : '') + (POS_KO[p.pos] || '') + '</small></span>' +
            '<span class="gm-check">' + (on ? (pen ? (s.squad.indexOf(p.id) + 1) + '번 키커' : '✓ 선택') : '+ 넣기') + '</span></button></li>';
        }).join('') + '</ul>';
      }
      html += '</section>';
    }

    if (m) {
      html += '<section class="gm-sec"><h3>4. 상대 난이도</h3><div class="comp-chips" role="group" aria-label="난이도">' +
        Object.keys(DIFFS).map(function (k) {
          var on = st.diff === k;
          return '<button type="button" class="chip chip-sm' + (on ? ' active' : '') + '" data-gm-diff="' + k + '" aria-pressed="' + on + '">' + DIFFS[k].name + '</button>';
        }).join('') + '</div><p class="gm-note">난이도는 상대 팀의 반응 속도, 이동 속도, 슛 정확도만 달라져요. 선수의 능력치는 포지션별 기본 설정이고, <strong>실제 선수의 능력과 무관한 게임 설정</strong>이에요.</p></section>';
      var sq = squadPlayers(), hasGk = sq.some(function (p) { return p.pos === 'GK'; });
      var ready = !!(s.side && sq.length === N && hasGk);
      html += '<div class="gm-startbar"><p>' + (ready ? (pen ? '키커 11명이 정해졌어요' : '선수 7명이 준비됐어요') :
        !s.side ? '응원할 팀을 골라 주세요' : !hasGk ? '골키퍼 1명을 골라 주세요 (' + sq.length + '/' + N + ')' : (pen ? '키커를 ' : '선수를 ') + (N - sq.length) + '명 더 골라 주세요 (' + sq.length + '/' + N + ')') + '</p>' +
        '<button type="button" class="btn" id="gm-start"' + (ready ? '' : ' disabled') + '>' + (pen ? '승부차기 시작' : '경기 시작') + '</button></div>';
    }

    var best = KC.storage.get(BEST_KEY, null), pbest = KC.storage.get(PEN_KEY, null);
    if (!pen && best) html += '<p class="data-note">내 최고 기록: 한 경기 최다 득점 <strong>' + best.goals + '골</strong> · 최대 득점차 <strong>+' + best.diff + '</strong> · 지금까지 ' + best.games + '경기</p>';
    if (pen && pbest) html += '<p class="data-note">승부차기 전적: <strong>' + pbest.wins + '승 ' + (pbest.games - pbest.wins) + '패</strong> · 지금까지 ' + pbest.games + '경기</p>';
    root.innerHTML = html;
  }

  root.addEventListener('click', function (e) {
    var vt = e.target.closest('[data-gm-view]');
    if (vt) { st.view = vt.dataset.gmView; KC.storage.set(VIEW_KEY, st.view); var sc0 = window.scrollY; renderSetup(); window.scrollTo(0, sc0); return; }
    var t = e.target.closest('[data-gm-match],[data-gm-side],[data-gm-pos],[data-gm-player],[data-gm-diff],[data-gm-auto],[data-gm-clear],[data-gm-mode],[data-gm-up],#gm-more,#gm-start');
    if (!t) return;
    var scroll = window.scrollY;
    if (t.dataset.gmMode) { if (st.mode !== t.dataset.gmMode) { st.mode = t.dataset.gmMode; st.sel.squad = []; st.note = ''; KC.storage.set(MODE_KEY, st.mode); } renderSetup(); window.scrollTo(0, scroll); return; }
    if (t.dataset.gmUp) { var ui = st.sel.squad.indexOf(t.dataset.gmUp); if (ui > 0) { var tmp = st.sel.squad[ui - 1]; st.sel.squad[ui - 1] = st.sel.squad[ui]; st.sel.squad[ui] = tmp; } renderSetup(); window.scrollTo(0, scroll); return; }
    if (t.dataset.gmMatch) { if (st.sel.match !== t.dataset.gmMatch) { st.sel.match = t.dataset.gmMatch; st.sel.side = null; st.sel.squad = []; st.sel.pos = ''; st.note = ''; } renderSetup(); }
    else if (t.dataset.gmSide) { if (st.sel.side !== t.dataset.gmSide) { st.sel.side = t.dataset.gmSide; st.sel.squad = []; st.sel.pos = ''; st.note = ''; } renderSetup(); }
    else if (t.dataset.gmPos !== undefined) { st.sel.pos = t.dataset.gmPos; renderSetup(); }
    else if (t.dataset.gmPlayer) { togglePlayer(t.dataset.gmPlayer); renderSetup(); }
    else if (t.dataset.gmAuto) { var mm = matchById(st.sel.match); st.sel.squad = (t.dataset.gmAuto === 'pen' ? autoPenOrder(mm[st.sel.side]) : autoLineup(mm[st.sel.side], t.dataset.gmAuto, st.autoN++ > 0)).map(function (p) { return p.id; }); st.note = ''; renderSetup(); }
    else if (t.dataset.gmClear) { st.sel.squad = []; st.note = ''; renderSetup(); }
    else if (t.dataset.gmDiff) { st.diff = t.dataset.gmDiff; KC.storage.set(DIFF_KEY, st.diff); renderSetup(); }
    else if (t.id === 'gm-more') { st.more = true; renderSetup(); }
    else if (t.id === 'gm-start') { if (st.mode === 'pen') startPenalty(); else startGame(); return; }
    window.scrollTo(0, scroll);
    if (t.dataset.gmMatch || t.dataset.gmSide) {
      var next = root.querySelectorAll('.gm-sec')[t.dataset.gmMatch ? 1 : 2];
      if (next) next.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  // ====================================================================
  // 2) 도트 스프라이트 (직접 그린 9x12 픽셀 인형, 얼굴 없음)
  //    S 셔츠 · P 반바지 · L 양말 · F 살색 · H 머리카락 · B 신발 · O 윤곽선
  // ====================================================================
  var SPR = {
    downA: ['..OOOOO..', '.OHHHHHO.', '.OFFFFFO.', '.OFFFFFO.', '..OFFFO..', '.OSSSSSO.', 'OFSSSSSFO', 'OFSSSSSFO', '.OPPPPPO.', '.OPPOPPO.', '.OLLOLLO.', '.OBBOBBO.'],
    downB: ['..OOOOO..', '.OHHHHHO.', '.OFFFFFO.', '.OFFFFFO.', '..OFFFO..', '.OSSSSSO.', 'OFSSSSSFO', 'OFSSSSSFO', '.OPPPPPO.', '.OPPOPPO.', 'OLLO.OLO.', 'OBBO.OBO.'],
    upA: ['..OOOOO..', '.OHHHHHO.', '.OHHHHHO.', '.OHHHHHO.', '..OFFFO..', '.OSSSSSO.', 'OFSSSSSFO', 'OFSSSSSFO', '.OPPPPPO.', '.OPPOPPO.', '.OLLOLLO.', '.OBBOBBO.'],
    upB: ['..OOOOO..', '.OHHHHHO.', '.OHHHHHO.', '.OHHHHHO.', '..OFFFO..', '.OSSSSSO.', 'OFSSSSSFO', 'OFSSSSSFO', '.OPPPPPO.', '.OPPOPPO.', 'OLLO.OLO.', 'OBBO.OBO.'],
    sideA: ['...OOOO..', '..OHHHHO.', '..OHFFFO.', '..OHFFFO.', '...OFFO..', '..OSSSSO.', '..OSSSSFO', '..OSSSSO.', '..OPPPPO.', '..OPPPPO.', '..OLLOLO.', '..OBBOBBO'],
    sideB: ['...OOOO..', '..OHHHHO.', '..OHFFFO.', '..OHFFFO.', '...OFFO..', '..OSSSSO.', '..OSSSSFO', '..OSSSSO.', '..OPPPPO.', '..OPPPPO.', '..OLLLLO.', '..OBBBBO.']
  };
  var sprCache = {};
  function sprite(key, jersey, shorts, socks, hair) {
    var id = key + jersey + shorts + socks + hair;
    if (sprCache[id]) return sprCache[id];
    var pal = { S: jersey, P: shorts, L: socks, F: '#e9bf96', H: hair, B: '#1d1d1d', O: '#171717' };
    var cv = document.createElement('canvas'); cv.width = 9; cv.height = 12;
    var cx = cv.getContext('2d');
    SPR[key].forEach(function (row, y) {
      for (var x = 0; x < 9; x++) { var c = row.charAt(x); if (c !== '.' && pal[c]) { cx.fillStyle = pal[c]; cx.fillRect(x, y, 1, 1); } }
    });
    return (sprCache[id] = cv);
  }

  // ====================================================================
  // 3) 경기 준비
  // ====================================================================
  function teamList(teamId) {
    return allPlayers().filter(function (p) { return p.teamId === teamId; })
      .sort(function (x, y) { return (x.no == null ? 999 : x.no) - (y.no == null ? 999 : y.no); });
  }
  function need() { return st.mode === 'pen' ? 11 : SQUAD_N; }      // 고를 선수 수 (축구 7명, 승부차기 키커 11명)
  // 승부차기 추천 순서: 공격수 → 미드필더 → 수비수 순(각 포지션은 등번호 순), 골키퍼는 마지막. 골키퍼는 1명만.
  function autoPenOrder(teamId) {
    var list = teamList(teamId), out = [], want = { FW: 3, MF: 4, DF: 3 };
    ['FW', 'MF', 'DF'].forEach(function (pos) { out = out.concat(list.filter(function (p) { return p.pos === pos; }).slice(0, want[pos])); });
    list.forEach(function (p) { if (out.length < 10 && p.pos !== 'GK' && out.indexOf(p) < 0) out.push(p); });   // 어느 포지션이 모자라면 다른 선수로 채움
    var gk = list.filter(function (p) { return p.pos === 'GK'; })[0];
    if (gk) out.push(gk);
    return out;
  }
  function squadPlayers() {         // 사용자가 고른 선수 (고른 순서 유지)
    var byId = {}; allPlayers().forEach(function (p) { byId[p.id] = p; });
    return st.sel.squad.map(function (id) { return byId[id]; }).filter(Boolean);
  }
  function togglePlayer(id) {       // 규칙: 7명까지, 골키퍼는 정확히 1명. 나머지 포지션은 자유
    var s = st.sel, i = s.squad.indexOf(id); st.note = '';
    if (i >= 0) { s.squad.splice(i, 1); return; }
    var p = allPlayers().filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var N = need();
    if (s.squad.length >= N) { st.note = '이미 ' + N + '명이에요. 위 목록에서 한 명을 빼고 골라 주세요.'; return; }
    if (p.pos === 'GK' && squadPlayers().some(function (x) { return x.pos === 'GK'; })) { st.note = '골키퍼는 1명만 넣을 수 있어요. 다른 골키퍼를 먼저 빼 주세요.'; return; }
    s.squad.push(id);
    if (s.squad.length === N && !squadPlayers().some(function (x) { return x.pos === 'GK'; })) st.note = N + '명이 찼는데 골키퍼가 없어요. 한 명을 빼고 골키퍼를 골라 주세요.';
  }

  // 자동 구성 ("AI 추천"): 이 기기 안에서 규칙으로만 계산한다. 골키퍼 1명 + 스타일별 포지션 수.
  // 등번호가 낮은 선수를 먼저 보되(주전 번호가 대체로 앞이라서), shuffle이면 앞쪽 후보 중에서 무작위로 고른다.
  function autoLineup(teamId, style, shuffle) {
    var list = teamList(teamId), plan = (AUTO_STYLES[style] || AUTO_STYLES.balance).n, out = [];
    function take(pos, n) {
      var pool = list.filter(function (p) { return p.pos === pos; });
      var cand = pool.slice(0, shuffle ? n + 2 : n), res = [];
      while (res.length < n && cand.length) res.push(cand.splice(shuffle ? Math.floor(rnd() * cand.length) : 0, 1)[0]);
      return res;
    }
    out = out.concat(take('GK', 1), take('DF', plan.DF), take('MF', plan.MF), take('FW', plan.FW));
    var used = {}; out.forEach(function (p) { used[p.id] = true; });
    list.forEach(function (p) { if (out.length < SQUAD_N && !used[p.id] && p.pos !== 'GK') { out.push(p); used[p.id] = true; } });   // 모자라면 필드 선수로 채움
    return out;
  }

  // 고른 선수 → 경기장 위치. 첫 번째는 골키퍼, 나머지는 포지션 줄(수비·미드·공격)에 가로로 고르게 세운다.
  function layoutSquad(players) {
    var gk = players.filter(function (p) { return p.pos === 'GK'; })[0] || players[0];
    var field = players.filter(function (p) { return p !== gk; });
    var out = [{ p: gk, group: 'GK', hx: PW / 2, hd: 9 }];
    ['DF', 'MF', 'FW'].forEach(function (g2) {
      var line = field.filter(function (p) { return p.pos === g2 || (g2 === 'MF' && p.pos === 'GK'); });   // 골키퍼가 둘이면 두 번째는 미드로
      line.forEach(function (p, i) { out.push({ p: p, group: g2, hx: Math.round(PW * (i + 1) / (line.length + 1)), hd: LINE_D[g2] }); });
    });
    return out;
  }

  function statsOf(group) { var s = (window.DATA && window.DATA.gameStats) || {}; return s[group] || { speed: 0.8, shot: 0.6, pass: 0.7, def: 0.6 }; }

  function makeUnit(it, idx, team, kit, diff) {
    var p = it.p, group = it.group, stt = statsOf(group);
    var u = { p: p, team: team, slot: idx, group: group, num: p && p.no != null ? p.no : idx + 1, kit: kit,
      hair: ['#2b1d12', '#6b4423', '#c9a24b', '#111111'][(p && p.no != null ? p.no : idx) % 4],
      hx: it.hx, hd: it.hd, stats: stt, diff: diff,
      speed: BASE_SPEED * (0.82 + 0.26 * stt.speed) * diff.speed,
      x: 0, y: 0, face: { x: 0, y: team === 'me' ? -1 : 1 }, tx: 0, ty: 0, thinkT: rnd() * diff.react,
      noPick: 0, tackleCd: 0, slide: null, stun: 0, holdUntil: 0, anim: 0, moving: false };
    placeHome(u); return u;
  }
  function placeHome(u) {
    u.x = u.hx; u.y = u.team === 'me' ? PH - u.hd : u.hd; u.tx = u.x; u.ty = u.y;
    u.face = { x: 0, y: u.team === 'me' ? -1 : 1 };
  }

  function pickKit(color, avoid) {      // 두 팀·골키퍼 색이 서로 겹치지 않게 고른다
    return color;
  }

  function startGame() {
    var s = st.sel, m = matchById(s.match);
    if (!m || !s.side) return;
    var mine = squadPlayers();
    if (mine.length !== SQUAD_N || !mine.some(function (p) { return p.pos === 'GK'; })) return;
    var oppSide = s.side === 'home' ? 'away' : 'home';
    var myTeam = teamOf(m[s.side]), oppTeam = teamOf(m[oppSide]);
    var oppStyles = Object.keys(AUTO_STYLES);                                  // 상대 선수단은 컴퓨터가 알아서 정한다 (스타일은 무작위)
    var mySquad = layoutSquad(mine), oppSquad = layoutSquad(autoLineup(m[oppSide], oppStyles[Math.floor(rnd() * oppStyles.length)], false));
    var myColor = myTeam ? myTeam.color : '#2467c9', oppColor = oppTeam ? oppTeam.color : '#d9382c';
    var light = colorDist(myColor, oppColor) < 90;                   // 색이 비슷하면 상대는 흰 셔츠 + 팀색 포인트
    var gkPool = ['#f2c200', '#2fbf71', '#ff7a1a', '#9b59d0', '#e91e8c'];
    function gkColor(avoid) { return gkPool.filter(function (c) { return colorDist(c, avoid[0]) > 90 && colorDist(c, avoid[1]) > 90; })[0] || '#f2c200'; }
    var kitMe = { jersey: myColor, shorts: shade(myColor, -0.45), socks: myColor };
    var kitOpp = light ? { jersey: '#f4f4f4', shorts: shade(oppColor, -0.2), socks: oppColor } : { jersey: oppColor, shorts: shade(oppColor, -0.45), socks: oppColor };
    var gkMe = gkColor([myColor, oppColor]), gkOpp = gkColor([myColor, oppColor, gkMe]);
    var dOpp = DIFFS[st.diff] || DIFFS.normal, dMe = DIFFS.normal;
    var units = [];
    mySquad.forEach(function (it, i) { units.push(makeUnit(it, i, 'me', i === 0 ? { jersey: gkMe, shorts: '#222222', socks: gkMe } : kitMe, dMe)); });
    oppSquad.forEach(function (it, i) { units.push(makeUnit(it, i, 'opp', i === 0 ? { jersey: gkOpp, shorts: '#222222', socks: gkOpp } : kitOpp, dOpp)); });
    var meU = units.filter(function (u) { return u.team === 'me' && u.group !== 'GK'; })[0] || units[0];

    g = { match: m, myTeam: myTeam, oppTeam: oppTeam, ctrl: meU, units: units, t: MATCH_SECONDS, time: 0,
      score: { me: 0, opp: 0 }, shots: 0, own: { me: 0, opp: 0 }, lastTouch: null,
      ball: { x: PW / 2, y: PH / 2, z: 0, vx: 0, vy: 0, vz: 0, owner: null },
      banner: null, msg: null, over: false, dead: false, swCd: 0, charge: null,
      joy: { x: 0, y: 0 }, kb: { l: 0, r: 0, u: 0, d: 0 }, raf: 0, last: 0, hud: {}, camY: PH / 2, shake: 0 };
    buildPlayDom();
    kickoff('me');
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    window.addEventListener('orientationchange', resizeCanvas);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    g.last = performance.now();
    g.raf = requestAnimationFrame(frame);
  }

  // 두 팀과 골키퍼 유니폼 색 (색이 비슷하면 상대는 흰 셔츠)
  function kitsFor(myTeam, oppTeam) {
    var myColor = myTeam ? myTeam.color : '#2467c9', oppColor = oppTeam ? oppTeam.color : '#d9382c';
    var light = colorDist(myColor, oppColor) < 90;
    var gkPool = ['#f2c200', '#2fbf71', '#ff7a1a', '#9b59d0', '#e91e8c'];
    function gkColor(avoid) { return gkPool.filter(function (c) { return avoid.every(function (a) { return colorDist(c, a) > 90; }); })[0] || '#f2c200'; }
    var gkMe = gkColor([myColor, oppColor]), gkOpp = gkColor([myColor, oppColor, gkMe]);
    return {
      me: { jersey: myColor, shorts: shade(myColor, -0.45), socks: myColor },
      opp: light ? { jersey: '#f4f4f4', shorts: shade(oppColor, -0.2), socks: oppColor } : { jersey: oppColor, shorts: shade(oppColor, -0.45), socks: oppColor },
      gkMe: { jersey: gkMe, shorts: '#222222', socks: gkMe }, gkOpp: { jersey: gkOpp, shorts: '#222222', socks: gkOpp }
    };
  }

  // ====================================================================
  // 승부차기 시작 (실제 게임은 js/penalty.js)
  // ====================================================================
  function startPenalty() {
    var s = st.sel, m = matchById(s.match);
    if (!m || !s.side || !KC.penalty) return;
    var mine = squadPlayers();
    if (mine.length !== 11 || !mine.some(function (p) { return p.pos === 'GK'; })) return;
    var oppSide = s.side === 'home' ? 'away' : 'home';
    var myTeam = teamOf(m[s.side]), oppTeam = teamOf(m[oppSide]);
    var oppOrder = autoPenOrder(m[oppSide]);
    teamList(m[oppSide]).forEach(function (p) { if (oppOrder.length < 11 && oppOrder.indexOf(p) < 0 && p.pos !== 'GK') oppOrder.splice(oppOrder.length - 1, 0, p); });   // 명단이 모자라면 채움
    KC.penalty.start({
      match: m, myTeam: myTeam, oppTeam: oppTeam, me: mine, opp: oppOrder, kits: kitsFor(myTeam, oppTeam),
      diff: DIFFS[st.diff] || DIFFS.normal,
      onExit: function () { renderSetup(); },
      onAgain: startPenalty,
      record: function (win) { var b = KC.storage.get(PEN_KEY, { wins: 0, games: 0 }); b.games++; if (win) b.wins++; KC.storage.set(PEN_KEY, b); }
    });
  }

  function buildPlayDom() {
    var div = document.createElement('div');
    div.className = 'gm-play'; div.id = 'gm-play';
    div.innerHTML =
      '<div class="gm-hud"><button type="button" class="gm-exit" id="gm-exit">나가기</button>' +
      '<div class="gm-score" id="gm-score">0 : 0</div><div class="gm-time" id="gm-time">2:00</div></div>' +
      '<div class="gm-who" id="gm-who"></div>' +
      '<div class="gm-stage" id="gm-stage"><canvas id="gm-canvas" aria-label="축구 경기장"></canvas></div>' +
      '<div class="gm-keys">PC: 방향키 이동 · D 슛(길게 누르면 세게 · 수비 땐 슬라이딩 · 공이 떠 있을 땐 해딩) · S 패스 · A 롱킥(우리 진영)/크로스(상대 진영)</div>' +
      '<div class="gm-controls"><div class="gm-joy" id="gm-joy" aria-label="이동 조이스틱"><div class="gm-knob" id="gm-knob"></div></div>' +
      '<div class="gm-btns"><button type="button" class="gm-act loft" id="gm-loft">롱킥</button><button type="button" class="gm-act pass" id="gm-pass">패스</button>' +
      '<button type="button" class="gm-act shoot" id="gm-shoot">슛</button></div></div>';
    document.body.appendChild(div);
    document.body.classList.add('gm-playing');
    document.body.classList.toggle('gm-pc', isPc());
    els = { play: div, canvas: div.querySelector('#gm-canvas'), stage: div.querySelector('#gm-stage'), score: div.querySelector('#gm-score'),
      time: div.querySelector('#gm-time'), who: div.querySelector('#gm-who'), joy: div.querySelector('#gm-joy'), knob: div.querySelector('#gm-knob') };
    els.ctx = els.canvas.getContext('2d');
    els.low = document.createElement('canvas'); els.lctx = els.low.getContext('2d');
    els.who.textContent = '조종: …';
    if (window.ResizeObserver) { els.ro = new ResizeObserver(function () { resizeCanvas(); }); els.ro.observe(els.stage); }   // 안내 줄 길이 등으로 영역이 바뀌어도 맞춘다

    var R = 46, pid = null;
    function joyMove(ev) {
      var r = els.joy.getBoundingClientRect();
      var dx = ev.clientX - (r.left + r.width / 2), dy = ev.clientY - (r.top + r.height / 2);
      var l = Math.sqrt(dx * dx + dy * dy), k = l > R ? R / l : 1;
      dx *= k; dy *= k;
      els.knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      g.joy.x = dx / R; g.joy.y = dy / R;
    }
    function joyEnd() { pid = null; g.joy.x = 0; g.joy.y = 0; els.knob.style.transform = ''; }
    els.joy.addEventListener('pointerdown', function (ev) { pid = ev.pointerId; try { els.joy.setPointerCapture(pid); } catch (e) { /* 무시 */ } joyMove(ev); ev.preventDefault(); });
    els.joy.addEventListener('pointermove', function (ev) { if (ev.pointerId === pid) joyMove(ev); });
    els.joy.addEventListener('pointerup', joyEnd);
    els.joy.addEventListener('pointercancel', joyEnd);

    var sh = div.querySelector('#gm-shoot');
    sh.addEventListener('pointerdown', function (ev) { ev.preventDefault(); try { sh.setPointerCapture(ev.pointerId); } catch (e) { /* 무시 */ } shootDown(); });
    sh.addEventListener('pointerup', function (ev) { ev.preventDefault(); shootUp(); });
    sh.addEventListener('pointercancel', function () { shootUp(); });
    div.querySelector('#gm-pass').addEventListener('pointerdown', function (ev) { ev.preventDefault(); doPass(); });
    els.loft = div.querySelector('#gm-loft'); els.shootBtn = sh;
    els.loft.addEventListener('pointerdown', function (ev) { ev.preventDefault(); doLoft(); });
    div.querySelector('#gm-exit').addEventListener('click', function () {
      if (g && !g.over && !window.confirm('경기를 그만두고 나갈까요? (기록은 저장되지 않아요)')) return;
      exitGame();
    });
  }

  function onKeyDown(e) {
    if (!g) return;
    var k = e.key, hit = true;
    if (k === 'ArrowLeft') g.kb.l = 1; else if (k === 'ArrowRight') g.kb.r = 1;
    else if (k === 'ArrowUp') g.kb.u = 1; else if (k === 'ArrowDown') g.kb.d = 1;
    else if (k === 'd' || k === 'D' || k === 'ㅇ') { if (!e.repeat) shootDown(); }
    else if (k === 's' || k === 'S' || k === 'ㄴ') { if (!e.repeat) doPass(); }
    else if (k === 'a' || k === 'A' || k === 'ㅁ') { if (!e.repeat) doLoft(); }
    else hit = false;
    if (hit) e.preventDefault();
  }
  function onKeyUp(e) {
    if (!g) return;
    var k = e.key;
    if (k === 'ArrowLeft') g.kb.l = 0; else if (k === 'ArrowRight') g.kb.r = 0;
    else if (k === 'ArrowUp') g.kb.u = 0; else if (k === 'ArrowDown') g.kb.d = 0;
    else if (k === 'd' || k === 'D' || k === 'ㅇ') shootUp();
  }

  // 화면 한 칸 = 게임 픽셀 약 3px. 낮은 해상도 버퍼(els.low)에 그리고 확대해서 보여준다
  function resizeCanvas() {
    if (!g || !els) return;
    var box = els.stage.getBoundingClientRect();
    var cw = Math.floor(box.width), ch = Math.floor(box.height);
    if (!(cw > 0 && ch > 0)) return;
    var S = Math.min(cw / VIEW_MIN_W, ch / VIEW_MIN_H);      // 멀리서 보기: 가로 160·세로 220 게임 픽셀 이상이 항상 보이게 한다
    g.S = S; g.BW = Math.ceil(cw / S); g.BH = Math.ceil(ch / S);
    els.canvas.width = cw; els.canvas.height = ch;
    els.canvas.style.width = cw + 'px'; els.canvas.style.height = ch + 'px';
    els.low.width = g.BW; els.low.height = g.BH;
  }

  // ====================================================================
  // 4) 규칙: 킥, 슛 게이지, 슬라이딩, 자동 교체, 세트 플레이
  // ====================================================================
  function mates(u) { return g.units.filter(function (x) { return x.team === u.team && x !== u; }); }
  function foes(u) { return g.units.filter(function (x) { return x.team !== u.team; }); }
  function goalY(team) { return team === 'me' ? 0 : PH; }            // 그 팀이 공격하는 골라인
  function ownGoalY(team) { return team === 'me' ? PH : 0; }
  function attackDir(team) { return team === 'me' ? -1 : 1; }

  function kick(u, dx, dy, speed, vz) {
    var b = g.ball, d = norm(dx, dy);
    b.owner = null;
    b.x = u.x + d.x * 5.5; b.y = u.y + d.y * 5.5; b.z = 0;
    b.vx = d.x * speed; b.vy = d.y * speed; b.vz = vz || 0;
    u.noPick = g.time + 0.4; u.holdUntil = 0; g.lastTouch = u.team;
    if (g.restart && g.restart.taker === u) g.restart = null;
  }

  function aimAtGoal(u, acc) {         // 상대 골대 안쪽을 노리되, 정확도에 따라 빗나간다
    var tx = PW / 2 + (rnd() - 0.5) * GOALW * 0.8, ty = goalY(u.team);
    var d = norm(tx - u.x, ty - u.y);
    var err = (1 - acc) * 0.55 * (rnd() * 2 - 1), c = Math.cos(err), s = Math.sin(err);
    return { x: d.x * c - d.y * s, y: d.x * s + d.y * c };
  }

  function bestMate(u) {              // 앞쪽에 있고 상대가 가깝지 않은 동료
    var best = null, bs = -1e9;
    mates(u).forEach(function (m) {
      if (m.group === 'GK' && u.group !== 'GK') return;
      var d = dist(m, u); if (d < 14) return;
      var adv = (u.y - m.y) * attackDir(u.team) * -1;       // 공격 방향으로 앞선 정도
      var near = foes(u).filter(function (f) { return dist(f, m) < 16; }).length;
      var sc = adv * 0.5 - d * 0.18 - near * 14 + (u.team === 'me' && u === g.ctrl ? 0 : 0);
      if (sc > bs) { bs = sc; best = m; }
    });
    return best ? { m: best, score: bs } : null;
  }

  function passTo(u, m) {
    var d = dist(u, m), acc = u.stats.pass * (u.team === 'me' ? 1 : u.diff.acc + 0.15);
    var mine = u.team === 'me';
    var err = mine ? 0 : (1 - Math.min(1, acc)) * 0.35 * (rnd() * 2 - 1);       // 우리 팀 패스는 보정: 빗나가지 않는다
    var px = m.x, py = m.y;
    if (mine) { px += clamp((m.tx - m.x) * 0.3, -12, 12); py += clamp((m.ty - m.y) * 0.3, -12, 12); }   // 받을 선수가 가는 쪽으로 약간 앞에 보낸다
    var dir = norm(px - u.x, py - u.y), c = Math.cos(err), s = Math.sin(err);
    var long = d > 110;
    kick(u, dir.x * c - dir.y * s, dir.x * s + dir.y * c, clamp(80 + d * 0.95, 100, 195), long ? 62 : 0);
    g.recv = m; g.recvUntil = g.time + 1.8;              // 패스를 받을 선수 (조종이 이쪽으로 넘어간다)
  }

  // 해딩 기회: 공이 공중(높이 6~38)에 떠서 조종 선수 머리 근처에 있을 때 D(슛 버튼)를 누르면 해딩슛
  function headChance(c) {
    var b = g.ball;
    return !b.owner && b.z > 6 && b.z < 38 && dist(c, b) < 13 && c.stun <= 0 && !c.slide;
  }
  function doHeader(c) {
    var b = g.ball, q = 1 - clamp(Math.abs(b.z - 18) / 20, 0, 1) * 0.5 - clamp(dist(c, b) / 13, 0, 1) * 0.5;   // 타이밍·거리가 좋을수록 1에 가깝다
    var dGoal = Math.abs(goalY(c.team) - c.y);
    var tx = PW / 2 + (rnd() - 0.5) * GOALW * 0.8, d = norm(tx - c.x, goalY(c.team) - c.y);
    var err = 0.08 * (rnd() * 2 - 1) + (1 - q) * 0.75 * (rnd() * 2 - 1) + (dGoal > 70 ? 0.15 * (rnd() * 2 - 1) : 0), cs = Math.cos(err), sn = Math.sin(err);
    b.owner = null; b.x = c.x + d.x * 3; b.y = c.y + d.y * 3;
    var sp = 90 + 55 * q;
    b.vx = (d.x * cs - d.y * sn) * sp; b.vy = (d.x * sn + d.y * cs) * sp; b.vz = -60;       // 머리로 내리꽂는다
    c.noPick = g.time + 0.4; c.jump = 0.35; g.lastTouch = c.team; g.recv = null; g.shots++;
    say(q > 0.7 ? '해딩슛!' : '해딩!');
  }

  function shootDown() {
    if (!g || g.over || g.banner) return;
    var c = g.ctrl, b = g.ball;
    if (c.stun > 0 || c.slide) return;
    if (headChance(c)) { doHeader(c); return; }
    // 선입력: 공이 날아오는 중에 D를 누르면 허공에 태클하지 않고, 공이 오면 해딩/슛을 한다
    if (!b.owner && (b.z > 3 || (g.recv === c && g.time < g.recvUntil)) && dist(c, b) < 90) { g.preShot = g.time + 1.2; return; }
    if (b.owner === c || (!b.owner && dist(c, b) < PICK + 5 && b.z < 8)) { g.charge = { t: 0, u: c }; return; }
    // 공이 없을 때는 슬라이딩 태클
    var d = c.face; c.slide = { t: 0.4, dx: d.x, dy: d.y };
  }
  function shootUp() {
    if (!g || !g.charge) return;
    var ch = g.charge, c = ch.u; g.charge = null;
    if (g.over || g.banner || g.ctrl !== c) return;
    var b = g.ball;
    if (!(b.owner === c || (!b.owner && dist(c, b) < PICK + 6 && b.z < 8))) return;
    var power = clamp(ch.t / 0.75, 0.25, 1);
    var toGoal = norm(PW / 2 - c.x, goalY(c.team) - c.y);
    var aim = (c.face.x * toGoal.x + c.face.y * toGoal.y) > 0.62 ? toGoal : c.face;
    var sp = (rnd() - 0.5) * 0.12, cs = Math.cos(sp), sn = Math.sin(sp);
    kick(c, aim.x * cs - aim.y * sn, aim.x * sn + aim.y * cs, 120 + 120 * power, power > 0.85 ? 58 : 0);   // 아주 세게 누르면 공이 뜬다
    g.shots++;
  }
  function doPass() {
    if (!g || g.over || g.banner) return;
    var c = g.ctrl, b = g.ball;
    if (c.stun > 0 || c.slide) return;
    if (!(b.owner === c || (!b.owner && dist(c, b) < PICK + 6 && b.z < 8))) return;
    var best = null, bs = -1e9;
    mates(c).forEach(function (m) {
      var d = dist(m, c), dir = norm(m.x - c.x, m.y - c.y);
      var sc = (dir.x * c.face.x + dir.y * c.face.y) * 90 - d * 0.35;     // 바라보는 방향에 가깝고 너무 멀지 않은 동료
      foes(c).forEach(function (f) {                                       // 패스 길목에 상대가 있으면 감점 (가로채기 방지)
        var t = clamp(((f.x - c.x) * (m.x - c.x) + (f.y - c.y) * (m.y - c.y)) / (d * d || 1), 0, 1);
        if (Math.sqrt(Math.pow(c.x + (m.x - c.x) * t - f.x, 2) + Math.pow(c.y + (m.y - c.y) * t - f.y, 2)) < 9) sc -= 45;
      });
      if (sc > bs) { bs = sc; best = m; }
    });
    if (best) passTo(c, best);
  }

  // 롱킥 / 크로스 (A키·버튼): 우리 진영에서는 앞쪽 동료에게 길게 띄우는 롱킥, 상대 진영에서는 골문 앞으로 올리는 크로스.
  function inOwnHalf(u) { return u.team === 'me' ? u.y > PH / 2 : u.y < PH / 2; }
  function doLoft() {
    if (!g || g.over || g.banner) return;
    var c = g.ctrl, b = g.ball;
    if (c.stun > 0 || c.slide) return;
    if (!(b.owner === c || (!b.owner && dist(c, b) < PICK + 6 && b.z < 8))) return;
    var cross = !inOwnHalf(c), gy = goalY(c.team), fwd = attackDir(c.team);
    var rcv = null, bs = -1e9;
    mates(c).forEach(function (m) {
      if (m.group === 'GK') return;
      var d = dist(m, c), adv = (m.y - c.y) * fwd;
      if (d < 35 || adv < 10) return;                                     // 너무 가깝거나 앞쪽이 아닌 동료는 제외
      var dir = norm(m.x - c.x, m.y - c.y), near = foes(c).filter(function (f) { return dist(f, m) < 14; }).length;
      var sc = (dir.x * c.face.x + dir.y * c.face.y) * 60 + adv * 0.35 - near * 14 - d * 0.05;
      if (cross) sc += Math.max(0, 70 - Math.abs(m.y - gy)) * 0.8 - Math.abs(m.x - PW / 2) * 0.3 + (m.group === 'FW' ? 25 : 0);   // 크로스는 골문 앞 공격수를 우선
      if (sc > bs) { bs = sc; rcv = m; }
    });
    var tx, ty;
    if (rcv) {                                                            // 받을 선수가 공이 떨어질 때쯤 있을 곳으로 보낸다
      var vx0 = rcv.tx - rcv.x, vy0 = rcv.ty - rcv.y, vl = Math.sqrt(vx0 * vx0 + vy0 * vy0), Dt = Math.sqrt(Math.pow(rcv.x - c.x, 2) + Math.pow(rcv.y - c.y, 2));
      var Tg = 2 * clamp(Dt * (cross ? 1.3 : 0.9), cross ? 105 : 80, cross ? 150 : 140) / 260, step = Math.min(vl, rcv.speed * Tg * 0.8);
      tx = rcv.x + (vl > 0.5 ? vx0 / vl * step : 0); ty = rcv.y + (vl > 0.5 ? vy0 / vl * step : 0);
    }
    else if (cross) { tx = PW / 2 + (c.x < PW / 2 ? 10 : -10); ty = gy - fwd * 22; }                // 받을 동료가 없으면 페널티 지점으로
    else { tx = clamp(c.x + c.face.x * 90, 8, PW - 8); ty = clamp(c.y + fwd * 120, 10, PH - 10); }
    var dx = tx - c.x, dy = ty - c.y, D = Math.sqrt(dx * dx + dy * dy) || 1;
    var vz = cross ? clamp(D * 1.3, 105, 150) : clamp(D * 0.9, 80, 140), T = 2 * vz / 260, spd = clamp(D / T * 1.08, 80, 210);   // 높이 띄워서 수비수 머리 위로 넘긴다 (크로스는 최고 약 40)
    var err = (1 - Math.min(1, c.stats.pass)) * 0.14 * (rnd() * 2 - 1), cs = Math.cos(err), sn = Math.sin(err);
    kick(c, (dx * cs - dy * sn) / D, (dx * sn + dy * cs) / D, spd, vz);
    g.airLock = g.time + 0.25;                                            // 막 찬 공은 바로 낚아챌 수 없다 (뜨는 동안)
    if (rcv) { g.recv = rcv; g.recvUntil = g.time + T + 1.0; }
    say(cross ? '크로스!' : '롱킥!');
  }

  // 조종 선수 자동 교체: 공을 가진 동료(패스 받은 선수) → 아니면 공에 가장 가까운 동료. 처음 고른 선수를 조금 우선한다.
  function pickCtrl() {
    var b = g.ball, mine = g.units.filter(function (u) { return u.team === 'me'; });
    if (b.owner && b.owner.team === 'me') { g.ctrl = b.owner; g.swCd = 0.3; return; }
    if (g.recv && g.recv.team === 'me' && !b.owner && g.time < g.recvUntil) { g.ctrl = g.recv; return; }
    if (g.swCd > 0) return;
    var best = null, bd = 1e9;
    mine.forEach(function (u) {
      if (u.group === 'GK' && dist(u, b) > 40) return;
      var d = dist(u, b) * (u === g.ctrl ? 0.85 : 1);
      if (d < bd) { bd = d; best = u; }
    });
    if (best && best !== g.ctrl) { g.ctrl = best; g.swCd = 0.35; }
  }

  function kickoff(team) {
    g.units.forEach(placeHome);
    var b = g.ball; b.x = PW / 2; b.y = PH / 2; b.z = 0; b.vx = b.vy = b.vz = 0; b.owner = null; g.restart = null; g.recv = null;
    var fw = g.units.filter(function (u) { return u.team === team && u.group === 'FW'; })[0] || g.units.filter(function (u) { return u.team === team && u.group === 'MF'; })[0] ||
      g.units.filter(function (u) { return u.team === team && u.group !== 'GK'; })[0];
    fw.x = PW / 2 - 3; fw.y = PH / 2 + (team === 'me' ? 6 : -6);
    b.owner = fw; fw.holdUntil = g.time + 0.9; g.lastTouch = team;
    if (team === 'me') g.ctrl = fw;
  }

  function say(text) { g.msg = { text: text, t: 1.1 }; }

  function setRestart(type, team, x, y) {          // 스로인·골킥·코너킥: 가까운 선수가 공을 들고 잠깐 뒤 차 준다
    var b = g.ball; b.vx = b.vy = b.vz = 0; b.z = 0; b.owner = null;
    var cand;
    if (type === 'goalkick') cand = g.units.filter(function (u) { return u.team === team && u.group === 'GK'; })[0];
    else {
      var bd = 1e9; cand = null;
      g.units.forEach(function (u) { if (u.team === team && u.group !== 'GK') { var d = Math.abs(u.x - x) + Math.abs(u.y - y); if (d < bd) { bd = d; cand = u; } } });
    }
    if (!cand) return;
    cand.x = x; cand.y = y; cand.tx = x; cand.ty = y;
    b.x = x; b.y = y; b.owner = cand; cand.holdUntil = g.time + (cand === g.ctrl || team === 'me' ? 1.6 : 1.0);
    g.restart = { type: type, team: team, taker: cand, until: g.time + 2.6 };
    g.lastTouch = team;
    foes(cand).forEach(function (f) { if (dist(f, cand) < 24) { var d = norm(f.x - x, f.y - y); f.x = x + d.x * 24; f.y = y + d.y * 24; f.x = clamp(f.x, 3, PW - 3); f.y = clamp(f.y, 3, PH - 3); } });
    if (team === 'me') g.ctrl = cand;
    say(type === 'throw' ? '스로인' : type === 'goalkick' ? '골킥' : '코너킥');
  }

  function goal(who) {
    g.score[who]++;
    g.banner = { text: who === 'me' ? '골!' : '실점…', t: 1.8, who: who };
    g.ball.vx = g.ball.vy = 0; g.ball.owner = null; g.shake = 0.5;
  }

  // ====================================================================
  // 5) AI: 행동마다 점수를 매겨 가장 높은 것을 고른다
  //    공 쫓기 / 위치 지키기 / 패스 / 슛 / 수비 압박 / 드리블 / 동료 돕기
  // ====================================================================
  function rankByBall(u) {             // 같은 팀에서 공에 몇 번째로 가까운가 (0 = 가장 가까움)
    var d = dist(u, g.ball), r = 0;
    mates(u).forEach(function (m) { if (m.group !== 'GK' && dist(m, g.ball) < d) r++; });
    return r;
  }
  function homeTarget(u) {             // 공 위치와 점유에 맞춰 대형을 앞뒤로 옮긴다
    var b = g.ball, bp = u.team === 'me' ? (PH - b.y) / PH : b.y / PH;      // 내 골에서 상대 골까지 공이 간 정도(0~1)
    var d = u.group === 'GK' ? u.hd : clamp(u.hd * (0.6 + 0.8 * bp), 22, 300);
    var x = u.group === 'GK' ? PW / 2 : u.hx + (b.x - u.hx) * 0.3;
    return { x: x, y: u.team === 'me' ? PH - d : d };
  }

  function think(u) {
    var b = g.ball, own = b.owner;
    u.thinkT = u.diff.react * (0.8 + rnd() * 0.5);
    if (u.stun > 0 || u.slide) return;
    if (u.group === 'GK') return thinkGK(u);
    var hasBall = own === u, teamHas = own && own.team === u.team, oppHas = own && own.team !== u.team;
    var rank = rankByBall(u), dBall = dist(u, b);

    if (hasBall) { if (u.team !== 'me') thinkOwner(u); return; }       // 우리 팀 공 주인은 사용자가 조종한다 (AI가 패스·슛하지 않음)

    // 포지션 역할 AI: 자기 구역(leash) 안에서만 공을 쫓고, 나머지는 역할에 맞게 움직인다.
    var h = homeTarget(u), fwd = attackDir(u.team);
    var elig = isNearZone(u, b);
    var er = 0;                                       // 자기 구역에서 공에 가까운 순위 (0 = 가장 가까움)
    if (elig) mates(u).forEach(function (m) { if (m.group !== 'GK' && isNearZone(m, b) && dist(m, b) < dBall) er++; });
    var act = 'hold', tx = h.x, ty = h.y;

    if (!own) {                                       // 공이 주인 없이 굴러가는 중: 자기 구역에서 가장 가까운 한 명만 쫓는다
      if (elig && er === 0) { act = 'chase'; tx = b.x + b.vx * 0.25; ty = b.y + b.vy * 0.25; }
    } else if (oppHas) {                              // 수비: 한 명은 압박, 한 명은 골문 쪽에서 커버, 나머지는 라인 유지
      var pressers = 2, near = dBall < 170;           // 공에 가까운 두 명이 압박한다 (자기 구역 밖이어도. 경기장이 넓어도 공을 뺏으러 오게)
      if (near && rank < pressers) {
        act = 'press'; tx = b.x; ty = b.y;                                    // 공이 있는 곳(공 주인 바로 앞)으로 달려든다
        if (own.moving && u.team === 'opp') { tx = b.x + own.face.x * 6; ty = b.y + own.face.y * 6; }   // 공 주인이 가는 길목으로 미리 간다
      } else if (near && rank === pressers && u.group !== 'FW') { act = 'cover'; tx = own.x * 0.7 + PW / 2 * 0.3; ty = own.y - fwd * 24; }
    } else if (teamHas) {                             // 공격: 포지션마다 다르게
      var wide = Math.abs(own.x - PW / 2) > 42;       // 공 주인이 사이드에 있으면 골문 앞으로 몰려 크로스를 받을 준비
      var prog = u.team === 'me' ? (PH - own.y) / PH : own.y / PH;     // 공이 상대 골대 쪽으로 간 정도 (0~1)
      if (u.group === 'DF') {                         // 수비수: 공격 땐 중앙선 조금 아래까지 올라와 가담하고, 한 명은 뒤에서 커버한다
        var dfs = mates(u).filter(function (m) { return m.group === 'DF'; }).concat([u]);
        dfs.sort(function (p, q) { return Math.abs(q.x - own.x) - Math.abs(p.x - own.x); });
        var cover = dfs.length >= 2 && dfs[0] === u;  // 공에서 가장 먼 수비수가 남는다
        var upY = PH / 2 - fwd * 30;                  // 중앙선에서 우리 쪽으로 30 아래
        act = 'hold';
        if (prog > 0.4 && !cover) ty = fwd < 0 ? Math.max(upY, own.y + 22) : Math.min(upY, own.y - 22);
        else ty = fwd < 0 ? Math.max(h.y, own.y + 22) : Math.min(h.y, own.y - 22);
      } else if (wide && u.group !== 'GK' && prog > 0.45 && (u.group === 'FW' || mates(u).filter(function (m) { return m.group === 'MF'; }).concat([u]).sort(function (p, q) { return dist(p, own) - dist(q, own); })[0] !== u)) {
        // 사이드 공격: 공격수는 골문 앞(가까운 포스트·먼 포스트), 미드필더는 박스 가장자리로 들어간다
        var grp = mates(u).filter(function (m) { return m.group === u.group; }).concat([u]);
        grp.sort(function (p, q) { return p.hx - q.hx; });
        var gi = grp.indexOf(u), gx = PW / 2 + (gi - (grp.length - 1) / 2) * 26;
        act = 'box'; tx = gx; ty = u.group === 'FW' ? goalY(u.team) - fwd * 26 : goalY(u.team) - fwd * 64;
      } else if (u.group === 'MF') {
        var mids = mates(u).filter(function (m) { return m.group === 'MF'; }).concat([u]);
        mids.sort(function (p, q) { return dist(p, own) - dist(q, own); });
        if (mids[0] === u) {                          // 가장 가까운 미드필더: 공 받으러 내려와 옆에서 패스 길을 열어 준다
          act = 'show'; tx = own.x + (own.x < PW / 2 ? 1 : -1) * 30; ty = own.y - fwd * 10;
        } else {                                      // 나머지 미드필더: 넓게 벌려 앞으로 올라간다
          act = 'support'; tx = own.x + (own.x < PW / 2 ? -1 : 1) * 34; ty = own.y + fwd * 38;   // 공 가진 선수 반대쪽 넓은 곳으로
        }
      } else if (u.group === 'FW') {                  // 공격수: 상대 수비 뒤 빈 공간으로 침투
        var fws = mates(u).filter(function (m) { return m.group === 'FW'; }).concat([u]);
        fws.sort(function (p, q) { return p.hx - q.hx; });
        var fi = fws.indexOf(u), spread = PW * (fi + 1) / (fws.length + 1);
        act = 'run'; tx = spread + (PW / 2 - spread) * 0.25; ty = own.y + fwd * 62;
        ty = fwd < 0 ? Math.max(32, ty) : Math.min(PH - 32, ty);
      }
    }
    // 같은 팀끼리 몰리지 않게 목표 지점을 서로 밀어낸다
    mates(u).forEach(function (m) {
      var mx = m.tx !== undefined ? m.tx : m.x, my = m.ty !== undefined ? m.ty : m.y, dx = tx - mx, dy = ty - my, d = Math.sqrt(dx * dx + dy * dy);
      if (d < 20 && m !== g.ctrl) { var k = (20 - d) / 2, n = d > 0.01 ? { x: dx / d, y: dy / d } : { x: u.hx < PW / 2 ? -1 : 1, y: 0 }; tx += n.x * k; ty += n.y * k; }
    });
    u.act = act; u.tx = clamp(tx, 5, PW - 5); u.ty = clamp(ty, 5, PH - 5);
  }

  var LEASH = { DF: 70, MF: 100, FW: 130 };           // 포지션별로 자기 자리에서 이 정도 안의 공만 쫓는다
  function isNearZone(u, b) {
    return dist(u, b) < 30 || Math.abs(b.y - homeTarget(u).y) < (LEASH[u.group] || 90);
  }

  function thinkOwner(u) {
    if (g.time < u.holdUntil) return;
    var gy = goalY(u.team), dGoal = Math.sqrt(Math.pow(PW / 2 - u.x, 2) + Math.pow(gy - u.y, 2));
    var pressure = foes(u).filter(function (f) { return dist(f, u) < 15; }).length;
    var nearAhead = foes(u).filter(function (f) { var d = dist(f, u); return d < 26 && (f.y - u.y) * attackDir(u.team) > 0; }).length;
    var shotScore = dGoal < 118 ? (108 - dGoal * 0.75 - nearAhead * 10) * (0.55 + 0.6 * u.stats.shot) : -50;
    var bm = bestMate(u);
    var passScore = bm ? 44 + bm.score * 0.55 + pressure * 16 + (u.group === 'DF' ? 14 : 0) : -50;
    var dribbleScore = 58 - nearAhead * 18 - pressure * 6 + (u.group === 'FW' ? 8 : 0);
    var best = 'dribble', bs = dribbleScore;
    if (shotScore > bs) { bs = shotScore; best = 'shoot'; }
    if (passScore > bs) { bs = passScore; best = 'pass'; }
    u.act = best;
    if (best === 'shoot') {
      var aim = aimAtGoal(u, u.team === 'me' ? 0.75 : u.diff.acc * (0.5 + 0.5 * u.stats.shot) + 0.12);
      kick(u, aim.x, aim.y, 150 + 80 * rnd(), dGoal > 80 && rnd() < 0.25 ? 55 : 0);
      if (u.team === 'me') g.shots++;
    } else if (best === 'pass') passTo(u, bm.m);
    else {                                         // 드리블: 골대 쪽으로, 앞에 상대가 있으면 옆으로 돌아간다
      var fx = PW / 2 - u.x, side = 0;
      var blocker = foes(u).filter(function (f) { return dist(f, u) < 26 && (f.y - u.y) * attackDir(u.team) > 0; })[0];
      if (blocker) side = (u.x < blocker.x ? -1 : 1) * 22;
      u.tx = clamp(u.x + clamp(fx, -30, 30) * 0.6 + side, 6, PW - 6); u.ty = clamp(u.y + attackDir(u.team) * 40, 6, PH - 6);
    }
  }

  function thinkGK(u) {
    var b = g.ball, own = b.owner, oy = ownGoalY(u.team);
    if (own === u) {                                // 공을 잡았다: 잠깐 뒤 가까운 동료에게 굴리거나 멀리 찬다 (우리 팀은 사용자가 직접 찬다)
      if (u.team === 'me' || g.time < u.holdUntil) return;
      var bm = bestMate(u);
      if (bm && rnd() < 0.7) passTo(u, bm.m);
      else kick(u, (rnd() - 0.5) * 0.8, attackDir(u.team), 175, 62);
      return;
    }
    var dBall = dist(u, b), inZone = Math.abs(b.y - oy) < 52 && Math.abs(b.x - PW / 2) < 42;
    if (!own && inZone && dBall < 34 && rankByBall(u) === 0) { u.act = 'chase'; u.tx = b.x; u.ty = b.y; return; }
    // 평소: 공의 좌우 위치를 따라 골문 앞을 지킨다. 슛이 오면 공이 가는 곳으로 미리 움직인다.
    var px = b.x, py = b.y;
    if (b.vy * attackDir(u.team) * -1 > 20) {          // 내 골 쪽으로 오는 공
      var t = Math.abs((oy - b.y) / (b.vy || 1)); px = b.x + b.vx * Math.min(t, 1.2);
    }
    u.act = 'guard';
    u.tx = clamp(px, PW / 2 - GOALW / 2 + 2, PW / 2 + GOALW / 2 - 2);
    u.ty = oy + (u.team === 'me' ? -1 : 1) * clamp(6 + Math.abs(py - oy) * 0.05, 6, 16);
  }

  function moveUnit(u, dt) {
    var dx = u.tx - u.x, dy = u.ty - u.y, d = Math.sqrt(dx * dx + dy * dy);
    u.moving = false;
    if (u.stun > 0 || g.time < u.holdUntil && g.ball.owner === u) return;
    if (d > 1.5) {
      var sp = u.speed * (u.act === 'dribble' ? 0.95 : 1) * (g.ball.owner === u ? 0.93 : 1), step = Math.min(d, sp * dt);
      u.x += dx / d * step; u.y += dy / d * step; u.face = { x: dx / d, y: dy / d }; u.moving = true;
    }
  }

  // ====================================================================
  // 6) 갱신
  // ====================================================================
  function update(dt) {
    g.time += dt;
    if (g.msg) { g.msg.t -= dt; if (g.msg.t <= 0) g.msg = null; }
    if (g.shake > 0) g.shake -= dt;
    if (g.banner) {
      g.banner.t -= dt;
      if (g.banner.t <= 0) { var who = g.banner.who; g.banner = null; kickoff(who === 'me' ? 'opp' : 'me'); }
      return;
    }
    g.t -= dt;
    if (g.t <= 0) { g.t = 0; finish(); return; }
    var b = g.ball;
    if (g.swCd > 0) g.swCd -= dt;
    pickCtrl();
    var c = g.ctrl;
    if (g.charge) { g.charge.t += dt; if (g.charge.u !== c) g.charge = null; }
    if (g.preShot) {
      if (g.time > g.preShot) g.preShot = 0;
      else if (headChance(c)) { g.preShot = 0; doHeader(c); }
      else if (b.owner === c) { g.preShot = 0; g.charge = { t: 0.45, u: c }; shootUp(); }            // 발밑에 떨어졌으면 바로 슛
    }
    if (g.recv && g.time >= g.recvUntil) g.recv = null;

    // 조종 선수 이동
    var ix = g.joy.x, iy = g.joy.y;
    if (Math.abs(ix) + Math.abs(iy) < 0.12) { ix = g.kb.r - g.kb.l; iy = g.kb.d - g.kb.u; }
    var mag = Math.min(1, Math.sqrt(ix * ix + iy * iy));
    c.moving = false;
    if (c.slide) {
      c.slide.t -= dt; c.x += c.slide.dx * 110 * dt; c.y += c.slide.dy * 110 * dt; c.moving = true;
      var own = b.owner;
      if (own && own.team !== c.team && own.group !== 'GK' && dist(c, b) < TACKLE_R + 1.5 && canTackle(c, own)) { if (rnd() < 0.8) { b.owner = null; steal(c, own); } c.slide.t = 0; }
      else if (!own && dist(c, b) < 7.5 && b.z < 6) { c.slide.t = 0; if (c.noPick < g.time) { b.owner = c; g.lastTouch = 'me'; } }
      if (c.slide.t <= 0) { c.slide = null; c.stun = 0.45; }
    } else if (c.stun > 0) c.stun -= dt;
    else if (!(g.time < c.holdUntil && b.owner === c)) {
      if (mag > 0.12) {
        var dir = norm(ix, iy), sp = c.speed * mag * (b.owner === c ? 0.93 : 1);
        c.x += dir.x * sp * dt; c.y += dir.y * sp * dt; c.face = dir; c.moving = true;
      }
    }

    // 조종 선수가 공을 들고 한참 가만히 있으면(특히 골키퍼·세트 플레이) 자동으로 처리해서 경기가 멈추지 않게 한다
    // (우리 팀 공 주인이 가만히 있어도 AI가 대신 패스·슛하지 않는다. 패스는 전부 사용자가 한다.)
    if (b.owner === c && c.holdUntil > g.time + 3) c.holdUntil = g.time + 0.3;   // 세트 플레이 대기가 길어지지 않게

    // 나머지 선수: AI
    g.units.forEach(function (u) {
      if (u === c) return;
      u.thinkT -= dt;
      if (u.thinkT <= 0) think(u);
      if (u.slide) u.slide = null;
      if (u.stun > 0) u.stun -= dt;
      moveUnit(u, dt);
    });
    // 서로 겹치지 않게 밀어낸다
    for (var i = 0; i < g.units.length; i++) for (var j = i + 1; j < g.units.length; j++) {
      var a = g.units[i], o = g.units[j], d = dist(a, o), min = UR * 1.7;
      if (d < min && d > 0.01) {
        var push = (min - d) / 2, nx = (a.x - o.x) / d, ny = (a.y - o.y) / d;
        if (!(g.time < a.holdUntil && b.owner === a)) { a.x += nx * push; a.y += ny * push; }
        if (!(g.time < o.holdUntil && b.owner === o)) { o.x -= nx * push; o.y -= ny * push; }
      }
    }
    g.units.forEach(function (u) { u.x = clamp(u.x, 2, PW - 2); u.y = clamp(u.y, 2, PH - 2); if (u.moving) u.anim += dt; if (u.tackleCd > 0) u.tackleCd -= dt; if (u.jump > 0) u.jump -= dt; });

    updateBall(dt);
    // 골키퍼 5초 규칙: 공을 잡고 5초가 지나면 자동으로 차낸다
    if (b.owner && b.owner.group === 'GK') {
      if (g.gkOwn !== b.owner) { g.gkOwn = b.owner; g.gkT = g.time; g.gkWarn = false; }
      else if (g.time - g.gkT > 5) { gkRelease(b.owner); g.gkOwn = null; }
      else if (g.time - g.gkT > 3 && !g.gkWarn && b.owner.team === 'me') { g.gkWarn = true; say('골키퍼는 5초 안에 차야 해요'); }
    } else g.gkOwn = null;
    if (b.owner) g.own[b.owner.team] += dt;
    // 카메라는 공을 부드럽게 따라간다
    var target = clamp(b.y - g.BH * 0.5, -GOALD - 6, PH + GOALD + 6 - g.BH);
    g.camY += (target - g.camY) * Math.min(1, dt * 6);
  }

  // 태클 규칙: 공 주인의 앞쪽·옆쪽에서만 뺏을 수 있다. 뒤에서는 뺏을 수 없다.
  var TACKLE_R = 6.5;      // 공까지의 거리 (선수끼리는 7.6 이내로 못 붙으므로, 공 주인 몸이 아니라 공을 기준으로 잡는다)
  function canTackle(f, o) {
    var d = norm(f.x - o.x, f.y - o.y);
    return d.x * o.face.x + d.y * o.face.y > 0.05;
  }

  function gkRelease(u) {
    var bm = bestMate(u);
    if (bm) passTo(u, bm.m); else kick(u, (rnd() - 0.5) * 0.8, attackDir(u.team), 175, 62);
    if (u.team === 'me') say('5초 규칙: 골키퍼가 공을 찼어요');
  }

  function steal(thief, victim) {
    g.ball.owner = thief; g.lastTouch = thief.team; victim.noPick = g.time + 0.6; thief.holdUntil = 0; thief.prot = g.time + 1.1;
    g.ball.vx = g.ball.vy = 0;
  }

  function updateBall(dt) {
    var b = g.ball;
    if (b.owner) {                                         // 드리블: 공이 발 앞에 붙어 다닌다
      var o = b.owner;
      b.x = o.x + o.face.x * 5; b.y = o.y + o.face.y * 5; b.z = 0; b.vx = b.vy = b.vz = 0; g.lastTouch = o.team;
      // 태클: 상대 선수가 공 주인에게 붙으면 빼앗을 수 있다
      if ((o.prot || 0) > g.time || o.group === 'GK') return;   // 방금 공을 잡은 선수와 공을 잡은 골키퍼는 뺏을 수 없다
      foes(o).forEach(function (f) {
        if (b.owner !== o || f.tackleCd > 0 || f.stun > 0 || f.slide || f.group === 'GK' && dist(f, o) > 12) return;
        if (dist(f, b) < TACKLE_R && canTackle(f, o)) {          // 공(주인 앞 5)에 발이 닿을 거리
          f.tackleCd = 0.7;
          var chance = 0.12 + 0.3 * f.stats.def * (f.team === 'opp' ? f.diff.speed : 1) - 0.06 * o.stats.pass;
          if (rnd() < chance) steal(f, o);
        }
      });
      return;
    }
    var rc = g.recv;                                       // 패스 보정: 날아가는 공이 받을 우리 선수 쪽으로 살짝 휜다
    if (rc && rc.team === 'me' && g.time < g.recvUntil) {
      var sp0 = Math.sqrt(b.vx * b.vx + b.vy * b.vy), dd = norm(rc.x - b.x, rc.y - b.y);
      if (sp0 > 20 && dist(rc, b) > 4 && (b.vx * dd.x + b.vy * dd.y) / sp0 > 0.35) {
        var k = Math.min(1, 5 * dt), nx2 = b.vx / sp0 * (1 - k) + dd.x * k, ny2 = b.vy / sp0 * (1 - k) + dd.y * k, nn = norm(nx2, ny2);
        b.vx = nn.x * sp0; b.vy = nn.y * sp0;
      }
    }
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.z > 0 || b.vz !== 0) {                           // 높이(로빙): 중력과 튕김
      b.vz -= 260 * dt; b.z += b.vz * dt;
      if (b.z <= 0) { b.z = 0; b.vz = b.vz < -30 ? -b.vz * 0.4 : 0; }
    }
    var f = Math.exp(-(b.z > 0 ? 0.1 : 1.15) * dt); b.vx *= f; b.vy *= f;
    if (b.z === 0 && b.vx * b.vx + b.vy * b.vy < 9) { b.vx = 0; b.vy = 0; }

    // 공중에 뜬 공: 근처 AI 선수는 머리로 걷어낼 수 있다 (수비가 크로스를 컷팅). 조종 선수는 사용자가 D로 해딩한다.
    if (b.z >= 9 && b.z < 38 && b.vz < 0) {                 // 내려오는 공만 (막 찬 공은 못 건드림)
      g.units.forEach(function (u) {
        if (u === g.ctrl || u.group === 'GK' || u.noPick > g.time || u.stun > 0 || u.slide || dist(u, b) > 8.5) return;
        u.noPick = g.time + 0.7;
        var chance = (u.group === 'DF' ? 0.38 : u.group === 'MF' ? 0.25 : 0.15) * (u.team === 'opp' ? u.diff.acc + 0.3 : 0.8);
        if (u.team !== 'me' && dist(g.ctrl, b) < 10) chance *= 0.5;      // 우리 공격수가 먼저 공 밑에 있으면 상대가 걷어내기 어렵다
        if (rnd() < chance) {
          b.vx = (rnd() - 0.5) * 110; b.vy = attackDir(u.team) * (70 + rnd() * 50); b.vz = 25;
          g.lastTouch = u.team; g.recv = null; u.jump = 0.35;
        }
      });
    }
    // 선수가 공을 잡는다 (낮은 공만, 너무 빠른 공은 튕겨 나감). 골키퍼는 선방.
    if (b.z < 9 && g.time >= (g.airLock || 0)) {
      var cand = null, cd = 1e9, sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      g.units.forEach(function (u) {
        if (u.noPick > g.time || u.stun > 0 || u.slide) return;
        var d = dist(u, b), reach = u.group === 'GK' ? PICK + 3.5 : PICK + (u === g.recv && u.team === 'me' ? 3 : 0);   // 패스 받는 선수는 공을 더 잘 잡는다
        if (d < reach && d < cd) { cd = d; cand = u; }
      });
      if (cand) {
        if (cand.group === 'GK') {
          var save = 0.35 + 0.5 * cand.stats.def * (cand.team === 'opp' ? cand.diff.acc + 0.2 : 0.85);
          if (sp < 70 || rnd() < save * (sp < 190 ? 1 : 0.55)) {
            if (sp > 110 && rnd() < 0.6) {                // 센 슛은 잡지 않고 옆으로 쳐내거나 펀칭한다
              var sd = Math.abs(b.x - cand.x) < 2 ? (rnd() < 0.5 ? -1 : 1) : (b.x < cand.x ? -1 : 1);
              b.vx = sd * (70 + rnd() * 40); b.vy = attackDir(cand.team) * (35 + rnd() * 40); b.vz = 50;
              cand.noPick = g.time + 0.45; g.lastTouch = cand.team; say(rnd() < 0.5 ? '펀칭!' : '쳐내기!');
            } else { b.owner = cand; cand.holdUntil = g.time + 0.9; g.lastTouch = cand.team; if (sp > 110) say('선방!'); }
          }
          else { var d1 = norm(b.x - cand.x, b.y - cand.y); b.vx = d1.x * sp * 0.6; b.vy = d1.y * sp * 0.6 + attackDir(cand.team) * 30; cand.noPick = g.time + 0.5; g.lastTouch = cand.team; say('선방!'); }
        } else if (sp < 215) { b.owner = cand; cand.holdUntil = 0; g.lastTouch = cand.team; cand.prot = g.time + 0.7; if (g.recv === cand) g.recv = null; }
        else { var d2 = norm(b.x - cand.x, b.y - cand.y); b.vx = d2.x * sp * 0.5; b.vy = d2.y * sp * 0.5; cand.noPick = g.time + 0.3; g.lastTouch = cand.team; }
        if (b.owner) return;
      }
    }
    // 경계: 옆선 → 스로인, 끝선 → 골 / 골킥 / 코너킥
    if (b.x < 0 || b.x > PW) {
      var team = g.lastTouch === 'me' ? 'opp' : 'me';
      setRestart('throw', team, b.x < 0 ? 1 : PW - 1, clamp(b.y, 6, PH - 6));
      return;
    }
    if (b.y < 0 || b.y > PH) {
      var topEnd = b.y < 0, attacker = topEnd ? 'me' : 'opp';             // 위쪽 끝선은 내가 공격하는 쪽
      var inMouth = Math.abs(b.x - PW / 2) < GOALW / 2;
      if (inMouth && b.z < GH) { goal(attacker); return; }
      var defender = attacker === 'me' ? 'opp' : 'me';
      if (g.lastTouch === attacker) setRestart('goalkick', defender, PW / 2, topEnd ? 18 : PH - 18);
      else setRestart('corner', attacker, b.x < PW / 2 ? 2 : PW - 2, topEnd ? 2 : PH - 2);
    }
  }

  // ====================================================================
  // 7) 그리기 (도트): 낮은 해상도 버퍼에 그리고 확대해서 보여준다
  // ====================================================================
  function pxCircle(ctx, cx, cy, r) {               // 도트로 원 그리기
    var x = r, y = 0, e = 1 - r;
    while (x >= y) {
      [[x, y], [y, x], [-x, y], [-y, x], [x, -y], [y, -x], [-x, -y], [-y, -x]].forEach(function (p) { ctx.fillRect(Math.round(cx + p[0]), Math.round(cy + p[1]), 1, 1); });
      y++; if (e < 0) e += 2 * y + 1; else { x--; e += 2 * (y - x + 1); }
    }
  }

  function drawPitch(ctx, ox, cy) {
    var BW = g.BW, BH = g.BH;
    ctx.fillStyle = '#1c5a30'; ctx.fillRect(0, 0, BW, BH);                                   // 경기장 밖
    var x0 = ox, y0 = Math.round(-cy), W = PW, H = PH;
    // 잔디 줄무늬 (스크롤될 때 줄무늬가 움직여서 속도감이 난다)
    for (var yy = 0; yy < H; yy += 20) {
      ctx.fillStyle = (yy / 20) % 2 ? '#2d8a4a' : '#339651';
      ctx.fillRect(x0, y0 + yy, W, Math.min(20, H - yy));
    }
    // 골대 뒤 그물 영역
    ctx.fillStyle = '#d6e4d8';
    ctx.fillRect(x0 + PW / 2 - GOALW / 2, y0 - GOALD, GOALW, GOALD); ctx.fillRect(x0 + PW / 2 - GOALW / 2, y0 + PH, GOALW, GOALD);
    ctx.fillStyle = '#9fb8a6';
    for (var nx = 0; nx < GOALW; nx += 2) { ctx.fillRect(x0 + PW / 2 - GOALW / 2 + nx, y0 - GOALD, 1, GOALD); ctx.fillRect(x0 + PW / 2 - GOALW / 2 + nx, y0 + PH, 1, GOALD); }
    ctx.fillStyle = '#ffffff';
    // 선
    ctx.fillRect(x0, y0, W, 1); ctx.fillRect(x0, y0 + H - 1, W, 1); ctx.fillRect(x0, y0, 1, H); ctx.fillRect(x0 + W - 1, y0, 1, H);
    ctx.fillRect(x0, y0 + Math.round(H / 2), W, 1);
    pxCircle(ctx, x0 + W / 2, y0 + H / 2, CIRC); ctx.fillRect(x0 + W / 2 - 1, y0 + H / 2 - 1, 2, 2);
    [0, 1].forEach(function (end) {
      var by = end ? y0 + H - PEND : y0;
      ctx.fillRect(x0 + (W - PENW) / 2, by + (end ? 0 : PEND), PENW, 1);
      ctx.fillRect(x0 + (W - PENW) / 2, by, 1, PEND); ctx.fillRect(x0 + (W + PENW) / 2 - 1, by, 1, PEND);
      var sx = x0 + (W - GAREA) / 2, sy = end ? y0 + H - 14 : y0;                                  // 골 에어리어
      ctx.fillRect(sx, sy + (end ? 0 : 14), GAREA, 1); ctx.fillRect(sx, sy, 1, 14); ctx.fillRect(sx + GAREA - 1, sy, 1, 14);
    });
    // 골대 기둥
    ctx.fillStyle = '#ffffff';
    [y0, y0 + H - 1].forEach(function (yy2, i) {
      ctx.fillRect(x0 + PW / 2 - GOALW / 2 - 1, yy2 + (i ? -1 : -1), 2, 3); ctx.fillRect(x0 + PW / 2 + GOALW / 2 - 1, yy2 + (i ? -1 : -1), 2, 3);
    });
  }

  function drawUnitPx(ctx, u, ox, cy, tms) {
    var key, flip = false, step = u.moving && (Math.floor(u.anim * 7) % 2) ? 'B' : 'A';
    var f = u.slide ? { x: u.slide.dx, y: u.slide.dy } : u.face;
    if (Math.abs(f.y) >= Math.abs(f.x) * 0.9) key = (f.y > 0 ? 'down' : 'up') + step;
    else { key = 'side' + step; flip = f.x < 0; }
    var spr = sprite(key, u.kit.jersey, u.kit.shorts, u.kit.socks, u.hair);
    var x = Math.round(ox + u.x), y = Math.round(u.y - cy);
    ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fillRect(x - 3, y - 1, 7, 2);                          // 그림자
    if (u.jump > 0) y -= Math.round(Math.sin(Math.PI * (1 - u.jump / 0.35)) * 7);                  // 해딩 점프
    if (u.slide || u.stun > 0.2) {                                                                    // 슬라이딩/넘어짐: 누운 모양
      ctx.save(); ctx.translate(x, y - 3); ctx.rotate((f.x >= 0 ? 1 : -1) * 1.4); ctx.drawImage(spr, -4, -6); ctx.restore();
    } else if (flip) { ctx.save(); ctx.translate(x + 5, y - 11); ctx.scale(-1, 1); ctx.drawImage(spr, 0, 0); ctx.restore(); }
    else ctx.drawImage(spr, x - 4, y - 11);
  }

  function drawBallPx(ctx, ox, cy) {
    var b = g.ball, x = Math.round(ox + b.x), y = Math.round(b.y - cy);
    var hi = clamp(b.z / 20, 0, 1);                                      // 높이 올라갈수록 그림자는 땅에 남고 작고 옅어진다
    ctx.fillStyle = 'rgba(0,0,0,' + (0.3 - 0.12 * hi).toFixed(2) + ')';
    ctx.fillRect(x - (hi > 0.5 ? 0 : 1), y, hi > 0.5 ? 2 : 3, 1);
    var by = y - 2 - Math.round(b.z * 0.9);
    ctx.fillStyle = '#171717'; ctx.fillRect(x - 2, by - 1, 4, 4);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 1, by - 1, 3, 3); ctx.fillRect(x - 2, by, 4, 2);
    ctx.fillStyle = '#7a7a7a'; ctx.fillRect(x, by + 1, 1, 1);
  }

  function draw(tms) {
    if (!els || !g.BW) return;
    var lctx = els.lctx, ctx = els.ctx, BW = g.BW, BH = g.BH;
    var ox = Math.round((BW - PW) / 2), cy = Math.round(g.camY);
    var sh = g.shake > 0 ? Math.round((rnd() - 0.5) * 2) : 0;
    lctx.setTransform(1, 0, 0, 1, sh, 0);
    lctx.imageSmoothingEnabled = false;
    drawPitch(lctx, ox, cy);
    var items = g.units.map(function (u) { return { y: u.y, u: u }; });
    var airborne = g.ball.z > 5;                                         // 공중에 뜬 공은 선수들 위에 그린다
    if (!airborne) items.push({ y: g.ball.y + 0.5, ball: true });
    items.sort(function (a, b) { return a.y - b.y; });
    items.forEach(function (it) { if (it.ball) drawBallPx(lctx, ox, cy); else drawUnitPx(lctx, it.u, ox, cy, tms); });
    if (airborne) drawBallPx(lctx, ox, cy);
    // 조종 중인 선수 표시: 머리 위 삼각형 (처음 고른 선수는 노란색, 자동으로 넘어간 선수는 흰색)
    var c = g.ctrl, cx = Math.round(ox + c.x), cyy = Math.round(c.y - cy);
    var bob = Math.round(Math.abs(Math.sin(tms / 160)) * 2);
    lctx.fillStyle = '#ffe27a';
    lctx.fillRect(cx - 3, cyy - 26 - bob, 7, 1); lctx.fillRect(cx - 2, cyy - 25 - bob, 5, 1); lctx.fillRect(cx - 1, cyy - 24 - bob, 3, 1); lctx.fillRect(cx, cyy - 23 - bob, 1, 1);
    // 슛 게이지
    if (g.charge && g.charge.u === c) {
      var p = clamp(g.charge.t / 0.75, 0, 1), gw = 16;
      lctx.fillStyle = '#111111'; lctx.fillRect(cx - gw / 2 - 1, cyy + 3, gw + 2, 4);
      lctx.fillStyle = p > 0.85 ? '#ff4a3a' : p > 0.5 ? '#ffb62e' : '#7ee07a'; lctx.fillRect(cx - gw / 2, cyy + 4, Math.round(gw * p), 2);
    }
    // 확대해서 화면에 옮긴다 (도트가 번지지 않게)
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(els.low, 0, 0, BW, BH, 0, 0, els.canvas.width, els.canvas.height);
    var S = g.S;
    // 선수 이름 (한국어, 성만): 머리 위에 띄운다. 내 팀은 흰색, 상대는 연한 빨강, 조종 중인 선수는 노랑
    var sx = els.canvas.width / BW, sy = els.canvas.height / BH;
    ctx.font = 'bold ' + Math.max(12, Math.round(S * 4.6)) + 'px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,.8)';
    g.units.forEach(function (u) {
      var nx = (ox + u.x) * sx, ny = (u.y - cy - 13) * sy - (u === c ? bob * sy : 0);
      if (ny < 0 || ny > els.canvas.height + 20) return;
      var label = shortName(u.p);
      ctx.fillStyle = u === c ? '#ffe27a' : u.team === 'me' ? '#ffffff' : '#ffb3ab';
      ctx.strokeText(label, nx, ny); ctx.fillText(label, nx, ny);
    });
    ctx.lineJoin = 'miter';
    var toast = g.banner ? g.banner.text : g.msg ? g.msg.text : '';
    if (toast) {
      var big = !!g.banner;
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, els.canvas.height * 0.4, els.canvas.width, big ? 84 : 44);
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold ' + (big ? 42 : 24) + 'px Arial, sans-serif'; ctx.textBaseline = 'middle';
      ctx.fillText(toast, els.canvas.width / 2, els.canvas.height * 0.4 + (big ? 43 : 23));
    }
  }

  function hud() {
    var s = g.score.me + ' : ' + g.score.opp, t = mmss(g.t);
    if (g.hud.s !== s) { g.hud.s = s; els.score.textContent = (g.myTeam ? g.myTeam.short : '내 팀') + ' ' + s + ' ' + (g.oppTeam ? g.oppTeam.short : '상대'); }
    if (g.hud.t !== t) { g.hud.t = t; els.time.textContent = t; }
    var hd = headChance(g.ctrl) ? '해딩' : '슛';
    if (g.hud.h !== hd) { g.hud.h = hd; els.shootBtn.textContent = hd; els.shootBtn.classList.toggle('head', hd === '해딩'); }
    var lf = inOwnHalf(g.ctrl) ? '롱킥' : '크로스';
    if (g.hud.l !== lf) { g.hud.l = lf; els.loft.textContent = lf; }
    var w = '조종 중: ' + g.ctrl.num + '번 ' + (g.ctrl.p ? pname(g.ctrl.p) : '');
    if (g.hud.w !== w) { g.hud.w = w; els.who.textContent = w; }
  }

  function frame(ts) {
    if (!g || g.dead) return;
    var dt = Math.min(0.05, (ts - g.last) / 1000 || 0.016);
    g.last = ts;
    if (!g.over) update(dt);
    draw(ts); hud();
    if (!g.dead) g.raf = requestAnimationFrame(frame);
  }

  // ====================================================================
  // 8) 끝났을 때: 결과, 최고 기록, 다시 하기
  // ====================================================================
  function finish() {
    g.over = true; g.charge = null;
    var total = g.own.me + g.own.opp, poss = total > 0 ? Math.round(g.own.me / total * 100) : 0;
    var my = g.score.me, op = g.score.opp, diff = my - op;
    var best = KC.storage.get(BEST_KEY, { goals: 0, diff: 0, games: 0 }), rec = [];
    if (my > best.goals) { best.goals = my; rec.push('최다 득점 ' + my + '골'); }
    if (diff > best.diff) { best.diff = diff; rec.push('최대 득점차 +' + diff); }
    best.games = (best.games || 0) + 1;
    KC.storage.set(BEST_KEY, best);
    var res = document.createElement('div');
    res.className = 'gm-result';
    res.innerHTML = '<div class="gm-result-card"><h2>' + (my > op ? '승리! 🎉' : my < op ? '아쉬운 패배' : '무승부') + '</h2>' +
      '<div class="gm-big">' + my + ' : ' + op + '</div>' +
      '<ul class="gm-stats"><li><span>슛 횟수</span><strong>' + g.shots + '회</strong></li><li><span>점유율</span><strong>' + poss + '%</strong></li>' +
      '<li><span>난이도</span><strong>' + (DIFFS[st.diff] || DIFFS.normal).name + '</strong></li></ul>' +
      '<p class="gm-best">' + (rec.length ? '🏅 새 최고 기록: ' + rec.join(', ') + '<br>' : '') +
      '최고 기록: 한 경기 최다 득점 ' + best.goals + '골 · 최대 득점차 +' + best.diff + '</p>' +
      '<button type="button" class="btn" id="gm-again">다시 하기</button>' +
      '<button type="button" class="btn btn-ghost" id="gm-other">다른 경기 고르기</button></div>';
    els.play.appendChild(res);
    res.querySelector('#gm-again').addEventListener('click', function () { exitGame(true); });
    res.querySelector('#gm-other').addEventListener('click', function () { exitGame(false); });
  }

  function exitGame(again) {
    if (g) { g.dead = true; cancelAnimationFrame(g.raf); }
    window.removeEventListener('resize', resizeCanvas);
    window.removeEventListener('orientationchange', resizeCanvas);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    if (els && els.ro) els.ro.disconnect();
    if (els && els.play && els.play.parentNode) els.play.parentNode.removeChild(els.play);
    document.body.classList.remove('gm-playing', 'gm-pc');
    els = null; g = null;
    if (again) startGame(); else renderSetup();
  }

  // 테스트용 공개 함수 (화면에는 쓰이지 않음)
  KC._gm = { isPc: isPc, sprite: sprite, shade: shade, textOn: textOn, shortName: shortName, pname: pname, clamp: clamp, rnd: rnd, mmss: mmss };   // js/penalty.js와 나눠 쓰는 도구
  KC._game = { state: function () { return g; }, step: function (sec) { for (var t = 0; t < sec; t += 0.016) update(0.016); } };

  // ====================================================================
  // 시작
  // ====================================================================
  var savedDiff = KC.storage.get(DIFF_KEY, 'normal'); if (DIFFS[savedDiff]) st.diff = savedDiff;
  var savedMode = KC.storage.get(MODE_KEY, 'match'); if (savedMode === 'pen') st.mode = 'pen';
  var savedView = KC.storage.get(VIEW_KEY, 'auto'); if (savedView === 'phone' || savedView === 'pc') st.view = savedView;
  KC.loadComp(COMP).then(function (d) {
    st.d = d;
    var now = Date.now();
    st.upcoming = d.matches.filter(function (m) { return m.status !== 'finished' && Date.parse(m.utc) >= now - 3 * 3600 * 1000; });
    renderSetup();
  }).catch(function () {
    root.innerHTML = '<div class="empty"><p>데이터 파일을 불러오지 못했어요.</p></div>';
  });
})();
