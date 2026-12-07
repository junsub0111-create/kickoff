// 공통 모듈 (window.KC): 시간 변환, 데이터 불러오기, 경기 카드, 경기 상세 시트, 즐겨찾기 저장
// 일정 탭과 내 팀 탭이 같이 쓴다. 외부 호출 없음. 설정은 localStorage에만 저장한다.
(function () {
  'use strict';

  var KC = window.KC = window.KC || {};
  var KST_MS = 9 * 3600 * 1000;
  var WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];
  KC.WEEKDAY = WEEKDAY;
  KC.DISCLAIMER = '과거 결과로 미리 학습한 통계 모델이며 실제 결과와 다를 수 있어요.';

  // ---------- 시간 (모든 시각은 UTC로 저장, 화면에서 KST로 변환) ----------
  function kstISO(ms) { return new Date(ms + KST_MS).toISOString(); }
  KC.dateKey = function (ms) { return kstISO(ms).slice(0, 10); };
  KC.timeText = function (utc) { return kstISO(Date.parse(utc)).slice(11, 16); };
  KC.parts = function (key) {
    var p = key.split('-');
    return { y: +p[0], m: +p[1], d: +p[2], w: new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay() };
  };
  KC.longLabel = function (key) {
    var p = KC.parts(key);
    return p.m + '월 ' + p.d + '일 (' + WEEKDAY[p.w] + ')';
  };
  KC.shortLabel = function (key) {
    var p = KC.parts(key);
    return p.m + '/' + p.d + '(' + WEEKDAY[p.w] + ')';
  };

  // 앱 하단 "데이터 마지막 갱신" (data/meta.js의 updatedAt, 한국 시간으로 표시)
  (function () {
    var el = document.getElementById('data-updated');
    var meta = window.DATA && window.DATA.meta;
    if (!el) return;
    if (!meta || isNaN(Date.parse(meta.updatedAt))) { el.textContent = '데이터 마지막 갱신: 알 수 없어요'; return; }
    var ms = Date.parse(meta.updatedAt);
    el.textContent = '데이터 마지막 갱신: ' + KC.longLabel(KC.dateKey(ms)) + ' ' + KC.timeText(meta.updatedAt) + ' (한국 시간)';
  })();

  KC.esc = function (s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  };
  var esc = KC.esc;

  // 대표색 위에서 글자가 잘 보이도록 흑/백 선택
  function textOn(hex) {
    var n = parseInt(hex.slice(1), 16);
    var lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
    return lum > 160 ? '#1c2430' : '#ffffff';
  }

  // 팀 대표색 원형 뱃지 (엠블럼은 쓰지 않는다)
  // data/crests.js(tools/make_crest_index.py가 만듦)에 팀 마크 파일이 있으면 그 이미지를, 없으면 색 뱃지를 쓴다.
  KC.badge = function (team) {
    var crests = (window.DATA && window.DATA.crests) || {};
    if (team && crests[team.id]) {
      return '<span class="badge crest" aria-hidden="true"><img src="' + esc(crests[team.id]) + '" alt=""></span>';
    }
    var color = team ? team.color : '#9aa5b1';
    var label = team ? team.short : '?';
    return '<span class="badge" style="background:' + color + ';color:' + textOn(color) + '" aria-hidden="true">' + esc(label) + '</span>';
  };

  // ---------- localStorage (막혀 있어도 앱이 멈추지 않게 메모리로 대신한다) ----------
  var mem = {};
  KC.storage = {
    get: function (key, fallback) {
      try {
        var v = window.localStorage.getItem(key);
        if (v !== null) return JSON.parse(v);
      } catch (e) { /* 저장소를 못 쓰면 메모리 값을 쓴다 */ }
      return key in mem ? mem[key] : fallback;
    },
    set: function (key, value) {
      mem[key] = value;
      try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 무시 */ }
    }
  };

  // ---------- 내 팀(즐겨찾기): "대회id:팀id" 형태로 저장 ----------
  var FAV_KEY = 'kickoff.favTeams.v1';
  var favListeners = [];
  function favRead() {
    var v = KC.storage.get(FAV_KEY, []);
    return Array.isArray(v) ? v : [];
  }
  function favNotify() { favListeners.forEach(function (fn) { fn(); }); }
  KC.favs = {
    key: function (comp, team) { return comp + ':' + team; },
    list: favRead,
    has: function (k) { return favRead().indexOf(k) >= 0; },
    toggle: function (k) {
      var l = favRead(), i = l.indexOf(k);
      if (i >= 0) l.splice(i, 1); else l.push(k);
      KC.storage.set(FAV_KEY, l);
      favNotify();
    },
    clear: function () { KC.storage.set(FAV_KEY, []); favNotify(); },
    onChange: function (fn) { favListeners.push(fn); }
  };
  // 다른 탭(창)에서 바꾼 경우도 반영
  window.addEventListener('storage', function (e) { if (e.key === FAV_KEY) favNotify(); });

  // ---------- 데이터 불러오기 (대회 파일은 필요할 때만 <script>로 추가) ----------
  var scripts = {};
  function loadScript(src) {
    if (!scripts[src]) {
      scripts[src] = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = function () { delete scripts[src]; reject(new Error(src)); };
        document.head.appendChild(s);
      });
    }
    return scripts[src];
  }

  KC.competitions = function () { return (window.DATA && window.DATA.competitions) || []; };

  var index = {};   // 경기 id -> { m, comp, teams }
  var compCache = {};
  // 반환: { comp, teams: {id: 팀}, matches: [현재 시즌 경기, 시간순] }
  KC.loadComp = function (id) {
    if (compCache[id]) return compCache[id];
    var comp = KC.competitions().filter(function (c) { return c.id === id; })[0];
    if (!comp) return Promise.reject(new Error('unknown comp ' + id));
    compCache[id] = Promise.all(comp.files.map(loadScript)).then(function () {
      var d = (window.DATA && window.DATA[id]) || {};
      var teams = {};
      (d.teams || []).forEach(function (t) { teams[t.id] = t; });
      var matches = (d.matches || [])
        .filter(function (m) { return m.season === comp.season; })
        .sort(function (a, b) { return a.utc < b.utc ? -1 : a.utc > b.utc ? 1 : 0; });
      // all: 모든 시즌 경기(순위표에서 지난 시즌을 볼 때 사용), seasons: 최신 시즌부터
      var all = d.matches || [];
      var seasons = [];
      all.forEach(function (m) { if (seasons.indexOf(m.season) < 0) seasons.push(m.season); });
      seasons.sort().reverse();
      var res = { comp: comp, teams: teams, matches: matches, all: all, seasons: seasons };
      matches.forEach(function (m) { index[m.id] = { m: m, comp: comp, teams: teams }; });
      return res;
    }, function (err) { delete compCache[id]; throw err; });
    return compCache[id];
  };

  // ---------- 예측 ----------
  KC.predictOf = function (m) {
    var c = index[m.id];
    return c && window.Predict ? window.Predict.match(c.comp.id, m.home, m.away) : null;
  };

  // 홈승/무/원정승 확률 막대
  KC.probHtml = function (p, big) {
    var h = Math.round(p.home * 100), d = Math.round(p.draw * 100), a = 100 - h - d;
    return '<div class="prob' + (big ? ' big' : '') + '" role="img" aria-label="홈승 ' + h + '%, 무승부 ' + d + '%, 원정승 ' + a + '%">' +
      '<div class="prob-bar"><span class="seg seg-h" style="flex-grow:' + p.home + '"></span>' +
      '<span class="seg seg-d" style="flex-grow:' + p.draw + '"></span>' +
      '<span class="seg seg-a" style="flex-grow:' + p.away + '"></span></div>' +
      '<div class="prob-txt"><span class="t-h">홈승 ' + h + '%</span><span class="t-d">무 ' + d + '%</span><span class="t-a">원정승 ' + a + '%</span></div>' +
      '</div>';
  };

  // 홈구장: "안필드 (Anfield)" 형태 문장. 정보가 없으면 빈 문자열
  KC.venueText = function (compId, teamId) {
    var v = window.DATA && window.DATA[compId] && window.DATA[compId].venues && window.DATA[compId].venues[teamId];
    return v ? v.ko + ' (' + v.en + ')' : '';
  };

  // ---------- 경기 카드 ----------
  // opts.date가 true면 라운드 대신 날짜를 보여준다 (여러 날짜가 섞인 목록용)
  KC.card = function (m, opts) {
    opts = opts || {};
    var c = index[m.id];
    var teams = c.teams, compId = c.comp.id;
    var now = Date.now();
    var finished = m.status === 'finished' && m.score;
    var stale = !finished && Date.parse(m.utc) < now && KC.dateKey(Date.parse(m.utc)) < KC.dateKey(now);
    var status = '';
    if (finished) status = '<span class="tag tag-done">종료</span>';
    else if (stale) status = '<span class="tag tag-stale">결과 미반영</span>';

    function row(id, score, mine, other) {
      var t = teams[id];
      var star = KC.favs.has(KC.favs.key(compId, id)) ? ' <span class="star" title="내 팀">★</span>' : '';
      var win = finished && mine > other ? ' win' : '';   // 이긴 팀은 굵게
      return '<div class="team-row' + win + '">' + KC.badge(t) + '<span class="team-name">' + esc(t ? t.name : id) + star + '</span>' +
        (finished ? '<span class="score">' + score + '</span>' : '') + '</div>';
    }
    var pred = finished ? null : KC.predictOf(m); // 끝난 경기는 이미 학습에 쓰인 결과라 예측을 보여주지 않는다
    var nameH = teams[m.home] ? teams[m.home].name : m.home, nameA = teams[m.away] ? teams[m.away].name : m.away;
    // 예측이 있는 경기와 끝난 경기는 눌러서 상세(예측 또는 결과 + 두 팀 유니폼)를 볼 수 있다
    var click = (pred || finished) ? ' tabindex="0" role="button" data-match="' + esc(m.id) + '" aria-label="' +
      esc(nameH + ' 대 ' + nameA + (finished ? ' 결과 보기' : ' 상세 보기')) + '"' : '';
    var sub = opts.date ? KC.shortLabel(KC.dateKey(Date.parse(m.utc))) : m.round + '라운드';
    var venue = KC.venueText(compId, m.home);
    var focus = opts.focus && (m.home === opts.focus || m.away === opts.focus) ? ' focus' : '';
    var hs = finished ? m.score[0] : 0, as = finished ? m.score[1] : 0;
    return '<li class="match' + ((pred || finished) ? ' clickable' : '') + focus + '"' + click + '>' +
      '<div class="match-row">' +
        '<div class="match-time"><strong>' + KC.timeText(m.utc) + '</strong><span>' + sub + '</span></div>' +
        '<div class="match-teams">' + row(m.home, hs, hs, as) + row(m.away, as, as, hs) +
          (venue ? '<div class="venue">' + esc(venue) + '</div>' : '') + '</div>' +
        (status ? '<div class="match-status">' + status + '</div>' : '') +
      '</div>' + (pred ? KC.probHtml(pred, false) : '') +
      (finished ? '<div class="match-hint">눌러서 경기 결과 보기</div>' : '') + '</li>';
  };

  // ---------- 경기 상세 (아래에서 올라오는 시트) ----------
  var sheetEl = null, lastFocus = null;

  function ensureSheet() {
    if (sheetEl) return sheetEl;
    sheetEl = document.createElement('div');
    sheetEl.className = 'sheet';
    sheetEl.hidden = true;
    sheetEl.innerHTML = '<div class="sheet-back" data-close="1"></div>' +
      '<div class="sheet-panel" role="dialog" aria-modal="true" aria-label="경기 상세"><div class="sheet-body"></div></div>';
    sheetEl.addEventListener('click', function (e) {
      if (e.target.closest('[data-close]')) KC.closeSheet();
    });
    document.body.appendChild(sheetEl);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !sheetEl.hidden) KC.closeSheet(); });
    return sheetEl;
  }

  KC.closeSheet = function () {
    if (!sheetEl) return;
    sheetEl.hidden = true;
    document.body.classList.remove('sheet-open');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  };

  // 끝난 경기의 득점 기록 (data/<대회>/goals.js, 위키백과 시즌 문서에서 미리 모은 것)
  // 가운데에 분, 왼쪽은 홈 득점·오른쪽은 원정 득점. 자책골은 득점이 인정된 팀 쪽에 "(자책골)"로 표시.
  KC.goalsHtml = function (c) {
    var all = window.DATA[c.comp.id] && window.DATA[c.comp.id].goals;
    var list = all ? all[c.m.id] : null;
    var head = '<h3 class="sheet-h">득점 기록</h3>';
    if (!list) return head + '<p class="goals-none">이 경기의 득점 기록 정보가 아직 없어요.</p>';
    if (!list.length) return head + '<p class="goals-none">양 팀 모두 골이 없었어요.</p>';
    var rows = list.map(function (g) {
      var who = esc(g.ko || g.n) + (g.k === 'pen' ? ' <small>(PK)</small>' : g.k === 'og' ? ' <small>(자책골)</small>' : '');
      var min = esc(g.m) + "'";
      return '<li class="goal-row"><span class="goal-h">' + (g.s === 0 ? '⚽ ' + who : '') + '</span>' +
        '<span class="goal-min">' + min + '</span>' +
        '<span class="goal-a">' + (g.s === 1 ? who + ' ⚽' : '') + '</span></li>';
    }).join('');
    return head + '<ul class="goal-list" aria-label="득점 기록">' + rows + '</ul>' +
      '<p class="goals-src">득점 기록 출처: 위키백과 구단별 시즌 문서 (CC BY-SA 4.0)</p>';
  };

  // 경기 상세 맨 위 전광판: 왼쪽 홈팀, 가운데 점수(끝난 경기) 또는 시작 시각, 오른쪽 원정팀 (사용자 요청 2026-12-07)
  function scoreboard(c) {
    var m = c.m, teams = c.teams;
    var h = teams[m.home], a = teams[m.away];
    var nameH = h ? h.name : m.home, nameA = a ? a.name : m.away;
    var done = m.status === 'finished' && m.score;
    function team(t, name, label, win) {
      return '<div class="sb-team' + (win ? ' win' : '') + '">' + KC.badge(t) +
        '<span class="sb-name">' + esc(name) + '</span><span class="sb-side">' + label + '</span></div>';
    }
    var mid = done
      ? '<div class="sb-score" aria-label="' + esc(nameH + ' ' + m.score[0] + ' 대 ' + m.score[1] + ' ' + nameA) + '">' +
          m.score[0] + '<span>:</span>' + m.score[1] + '</div><div class="sb-state">경기 종료</div>'
      : '<div class="sb-vs">VS</div><div class="sb-state">' + KC.timeText(m.utc) + ' 시작</div>';
    var title = done ? nameH + ' ' + m.score[0] + ' 대 ' + m.score[1] + ' ' + nameA : nameH + ' 대 ' + nameA;
    return '<h2 class="sr-only">' + esc(title) + '</h2>' +
      '<div class="scoreboard">' +
        team(h, nameH, '홈', done && m.score[0] > m.score[1]) +
        '<div class="sb-mid">' + mid + '</div>' +
        team(a, nameA, '원정', done && m.score[1] > m.score[0]) +
      '</div>' +
      '<p class="sheet-when sb-when">' + KC.longLabel(KC.dateKey(Date.parse(m.utc))) + ' ' + KC.timeText(m.utc) + ' (한국 시간) · ' + m.round + '라운드</p>' +
      (KC.venueText(c.comp.id, m.home) ? '<p class="sheet-venue sb-when">경기장: ' + esc(KC.venueText(c.comp.id, m.home)) + '</p>' : '') +
      searchLinks(c, nameH, nameA, done);
  }

  // 라인업·경기 기록 검색 링크 (사용자 요청 2026-12-07).
  // 앱이 데이터를 받아 오는 게 아니라, 사용자가 누르면 새 탭에서 검색 결과가 열리는 일반 링크다(fetch 아님).
  function searchLinks(c, nameH, nameA, done) {
    var p = KC.dateKey(Date.parse(c.m.utc)).split('-');
    var q = nameH + ' ' + nameA + ' ' + p[0] + '년 ' + (+p[1]) + '월 ' + (+p[2]) + '일 ' + (done ? '라인업' : '예상 라인업');
    var enc = encodeURIComponent(q);
    function a(href, label) {
      return '<a class="btn btn-ghost search-link" href="' + href + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
    }
    return '<div class="search-links">' +
      a('https://www.google.com/search?q=' + enc, '구글에서 라인업·기록 보기') +
      a('https://search.naver.com/search.naver?query=' + enc, '네이버에서 보기') +
      '</div><p class="search-note">새 탭에서 "' + esc(q) + '" 검색 결과가 열려요.</p>';
  }

  // 끝난 경기: 전광판, 득점 기록, 그리고 버튼으로 펼치는 두 팀 유니폼
  function openFinished(c, trigger) {
    var m = c.m, teams = c.teams, compId = c.comp.id;
    var h = teams[m.home], a = teams[m.away];
    var nameH = h ? h.name : m.home, nameA = a ? a.name : m.away;
    function side(t, id, name, label) {
      return '<div class="kit-side"><div class="kit-side-head">' + KC.badge(t) + '<span>' + esc(name) + '<small>' + label + '</small></span></div>' +
        '<div class="kit-thumbs">' + (KC.kitStrip ? KC.kitStrip(compId, id) : '') + '</div>' +
        '<button type="button" class="btn btn-ghost" data-kit-team="' + esc(compId + ':' + id) + '">' + esc(name) + ' 유니폼 크게 보기</button></div>';
    }
    var html =
      scoreboard(c) +
      (KC.goalsHtml ? KC.goalsHtml(c) : '') +
      // 유니폼은 처음엔 접어 두고 버튼을 눌러야 보인다 (사용자 요청 2026-12-07)
      '<button type="button" class="btn btn-ghost kit-toggle" aria-expanded="false" aria-controls="match-kits">두 팀 유니폼 보기</button>' +
      '<div id="match-kits" hidden>' +
      side(h, m.home, nameH, '홈') + side(a, m.away, nameA, '원정') +
      '<p class="disclaimer">이 경기에서 실제로 입은 유니폼은 정보가 없어서, 두 팀의 2026-27 유니폼을 모두 보여드려요.</p></div>' +
      '<button type="button" class="btn sheet-close" data-close="1">닫기</button>';
    KC.showSheet(html, trigger, '경기 결과');
    var tg = sheetEl.querySelector('.kit-toggle'), box = sheetEl.querySelector('#match-kits');
    tg.addEventListener('click', function () {
      var open = box.hidden;
      box.hidden = !open;
      tg.setAttribute('aria-expanded', open ? 'true' : 'false');
      tg.textContent = open ? '유니폼 접기' : '두 팀 유니폼 보기';
    });
  }

  KC.openSheet = function (id, trigger) {
    var c = index[id];
    if (!c) return;
    var m = c.m, teams = c.teams;
    if (m.status === 'finished' && m.score) { openFinished(c, trigger); return; }
    var p = KC.predictOf(m);
    if (!p) return;
    var why = window.Predict.explain(c.comp.id, m.home, m.away);
    var h = teams[m.home], a = teams[m.away];
    var nameH = h ? h.name : m.home, nameA = a ? a.name : m.away;
    var html =
      scoreboard(c) +
      '<div class="kit-links"><button type="button" class="btn btn-ghost" data-kit-team="' + esc(c.comp.id + ':' + m.home) + '">' + esc(nameH) + ' 유니폼 보기</button>' +
      '<button type="button" class="btn btn-ghost" data-kit-team="' + esc(c.comp.id + ':' + m.away) + '">' + esc(nameA) + ' 유니폼 보기</button></div>' +
      '<h3 class="sheet-h">AI 승부 예측</h3>' + KC.probHtml(p, true) +
      '<div class="xscore"><span class="xscore-label">예상 스코어</span>' +
      '<strong>' + p.score[0] + ' : ' + p.score[1] + '</strong>' +
      '<span class="xscore-sub">기대 득점 ' + p.xgHome.toFixed(1) + ' : ' + p.xgAway.toFixed(1) + '</span></div>' +
      '<h3 class="sheet-h">왜 이렇게 예측했나요?</h3><p class="why">' + esc(why.text) + '</p>' +
      '<p class="disclaimer">' + KC.DISCLAIMER + '</p>' +
      '<button type="button" class="btn sheet-close" data-close="1">닫기</button>';
    KC.showSheet(html, trigger, '경기 상세');
  };

  // 아래에서 올라오는 시트에 html을 보여준다 (경기 상세, 선수 상세가 같이 쓴다)
  KC.showSheet = function (html, trigger, label) {
    var el = ensureSheet();
    el.querySelector('.sheet-panel').setAttribute('aria-label', label || '상세');
    el.querySelector('.sheet-body').innerHTML = html;
    lastFocus = trigger || null;
    el.hidden = false;
    document.body.classList.add('sheet-open');
    var close = el.querySelector('.sheet-close');
    if (close) close.focus();
  };

  // 어느 화면에서든 data-match 카드를 누르거나 Enter·Space를 누르면 상세 시트를 연다
  function openFrom(e) {
    var t = e.target.closest ? e.target.closest('[data-match]') : null;
    if (t) KC.openSheet(t.dataset.match, t);
  }
  document.addEventListener('click', openFrom);
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest && e.target.closest('[data-match]')) {
      e.preventDefault();
      openFrom(e);
    }
  });
})();
