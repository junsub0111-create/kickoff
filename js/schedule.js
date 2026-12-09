// 일정 탭: 대회 선택, 내 팀만 보기, 이번 주 볼만한 경기, 날짜 스트립, 경기 목록
// 공통 기능(시간 변환, 카드, 상세 시트, 즐겨찾기)은 js/common.js의 KC를 쓴다.
(function () {
  'use strict';

  var KC = window.KC;
  var esc = KC.esc, dateKey = KC.dateKey, timeText = KC.timeText, longLabel = KC.longLabel, parts = KC.parts;
  var ONLY_FAV_KEY = 'kickoff.onlyFav.v1';
  var root = document.getElementById('view-schedule');
  var state = {
    comp: null, teams: {}, all: [],          // 현재 대회와 전체 경기
    byDate: {}, dates: [], date: null,       // '내 팀만 보기'가 적용된 날짜별 경기
    baseKey: null,
    onlyFav: KC.storage.get(ONLY_FAV_KEY, false) === true
  };

  function body() { return document.getElementById('sch-body'); }

  // ---------- 화면 뼈대 ----------
  function renderShell() {
    var comps = KC.competitions();
    if (!comps.length) {
      root.innerHTML = '<div class="empty"><p>표시할 대회가 없어요.</p></div>';
      return false;
    }
    var chips = comps.map(function (c) {
      return '<button type="button" class="chip" data-comp="' + esc(c.id) + '">' + esc(c.name) + '</button>';
    }).join('');
    root.innerHTML =
      '<div class="comp-chips" role="tablist" aria-label="대회 선택">' + chips + '</div>' +
      '<label class="only-fav"><input type="checkbox" id="only-fav"' + (state.onlyFav ? ' checked' : '') + '>' +
      '<span>★ 내 팀만 보기</span></label>' +
      '<div id="sch-body"></div>';
    root.querySelector('.comp-chips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-comp]');
      if (b) selectComp(b.dataset.comp);
    });
    document.getElementById('only-fav').addEventListener('change', function (e) {
      state.onlyFav = e.target.checked;
      KC.storage.set(ONLY_FAV_KEY, state.onlyFav);
      rebuild(true);
    });
    // 내 팀을 바꾸면 일정도 바로 갱신
    KC.favs.onChange(function () { if (state.comp) rebuild(false); });
    return true;
  }

  function markCompChip() {
    root.querySelectorAll('.comp-chips .chip').forEach(function (b) {
      var on = b.dataset.comp === state.comp.id;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }

  // ---------- 대회 선택 ----------
  function selectComp(id) {
    var comp = KC.competitions().filter(function (c) { return c.id === id; })[0];
    if (!comp) return;
    state.comp = comp;
    markCompChip();
    body().innerHTML = '<div class="empty"><p>일정을 불러오는 중이에요…</p></div>';
    KC.loadComp(id).then(function (d) {
      state.teams = d.teams;
      state.all = d.matches;
      var fin = d.matches.filter(function (m) { return m.status === 'finished'; });
      // 데이터 기준일: 결과가 들어 있는 가장 늦은 경기의 날짜(KST)
      state.baseKey = fin.length ? dateKey(Date.parse(fin[fin.length - 1].utc)) : null;
      rebuild(true);
    }).catch(function () {
      body().innerHTML =
        '<div class="empty"><p>데이터 파일을 불러오지 못했어요.</p>' +
        '<button type="button" class="btn" id="sch-retry">다시 시도</button></div>';
      document.getElementById('sch-retry').addEventListener('click', function () { selectComp(id); });
    });
  }

  function isFavMatch(m) {
    return KC.favs.has(KC.favs.key(state.comp.id, m.home)) || KC.favs.has(KC.favs.key(state.comp.id, m.away));
  }

  function visible() {
    return state.onlyFav ? state.all.filter(isFavMatch) : state.all;
  }

  // 보여줄 경기 목록(내 팀만 보기 적용)으로 날짜 목록을 다시 만든다. resetDate가 true면 날짜도 처음 위치로.
  function rebuild(resetDate) {
    state.byDate = {};
    visible().forEach(function (m) {
      var k = dateKey(Date.parse(m.utc));
      (state.byDate[k] = state.byDate[k] || []).push(m);
    });
    var today = dateKey(Date.now());
    var keys = Object.keys(state.byDate).sort();
    var set = keys.slice();
    if (set.indexOf(today) < 0) set.push(today); // 오늘은 경기가 없어도 스트립에 보여준다
    state.dates = set.sort();

    if (resetDate || state.dates.indexOf(state.date) < 0) {
      // 처음에는 오늘 이후 가장 가까운 경기 날짜, 없으면 마지막 경기 날짜
      var upcoming = keys.filter(function (k) { return k >= today; });
      state.date = upcoming.length ? upcoming[0] : keys[keys.length - 1] || today;
    }
    render(resetDate);
  }

  // ---------- 이번 주 볼만한 경기 ----------
  // 앞으로 7일 안의 예정 경기 중 확률 차이(1등 - 2등)가 가장 작은 3개.
  // 7일 안에 경기가 없으면 가장 가까운 경기일부터 7일을 본다.
  function pickClose() {
    var now = Date.now(), DAY = 24 * 3600 * 1000;
    var up = visible().filter(function (m) { return m.status !== 'finished' && Date.parse(m.utc) >= now; });
    if (!up.length) return { list: [], label: '' };
    var from = now, label = '이번 주 볼만한 경기';
    if (!up.some(function (m) { return Date.parse(m.utc) < now + 7 * DAY; })) {
      from = Date.parse(up[0].utc);
      label = '다가오는 볼만한 경기';
    }
    var scored = [];
    up.forEach(function (m) {
      var t = Date.parse(m.utc);
      if (t < from || t >= from + 7 * DAY) return;
      var p = KC.predictOf(m);
      if (!p) return;
      var s = [p.home, p.draw, p.away].sort(function (x, y) { return y - x; });
      scored.push({ m: m, p: p, gap: s[0] - s[1] });
    });
    scored.sort(function (x, y) { return x.gap - y.gap; });
    return { list: scored.slice(0, 3), label: label };
  }

  function nameOf(id) { return state.teams[id] ? state.teams[id].name : id; }

  function picksHtml() {
    var r = pickClose();
    if (!r.list.length) return '';
    var items = r.list.map(function (x) {
      var m = x.m;
      return '<li class="pick" tabindex="0" role="button" data-match="' + esc(m.id) + '" aria-label="' +
        esc(nameOf(m.home) + ' 대 ' + nameOf(m.away) + ' 상세 보기') + '">' +
        '<div class="pick-top"><span class="pick-when">' + longLabel(dateKey(Date.parse(m.utc))) + ' ' + timeText(m.utc) + '</span>' +
        '<span class="pick-teams">' + KC.badge(state.teams[m.home]) + esc(nameOf(m.home)) + ' <em>vs</em> ' +
        KC.badge(state.teams[m.away]) + esc(nameOf(m.away)) + '</span></div>' +
        KC.probHtml(x.p, false) + '</li>';
    }).join('');
    return '<section class="picks"><h2 class="picks-title">' + r.label + '</h2>' +
      '<p class="picks-sub">누가 이길지 가장 알 수 없는 경기예요.</p><ul class="pick-list">' + items + '</ul></section>';
  }

  // ---------- AI 예측 적중률 (경기 전 예측 기록으로 계산) ----------
  function accHtml() {
    var list = visible().filter(function (m) { return m.status === 'finished' && m.score; });
    var r = KC.accuracyOf(list);
    if (!r.n) return '';
    function pc(x) { return Math.round(x * 100 / r.n); }
    // 최근 30경기
    var withPre = list.filter(function (m) { return KC.preOf(m); })
      .sort(function (a, b) { return a.utc < b.utc ? -1 : 1; });
    var recent = KC.accuracyOf(withPre.slice(-30));
    return '<details class="acc"' + (state.accOpen ? ' open' : '') + '><summary><span class="acc-title">🤖 AI 예측 적중률' + (state.onlyFav ? ' (내 팀 경기)' : '') + '</span>' +
      '<span class="acc-big">' + pc(r.hit) + '%</span><span class="acc-sub">' + r.n + '경기 중 ' + r.hit + '경기 적중 · 자세히</span></summary>' +
      '<ul class="ts-cards">' +
      '<li><b>' + pc(r.hit) + '%</b><span>승·무·패 적중</span></li>' +
      '<li><b>' + r.exact + '경기</b><span>스코어까지 적중 (' + pc(r.exact) + '%)</span></li>' +
      (recent.n ? '<li><b>' + Math.round(recent.hit * 100 / recent.n) + '%</b><span>최근 ' + recent.n + '경기 적중</span></li>' : '') +
      '<li><b>' + pc(r.homeWins) + '%</b><span>비교: 항상 홈승을 찍으면</span></li>' +
      '<li><b>33%</b><span>비교: 아무렇게나 찍으면</span></li></ul>' +
      '<p class="data-note">이번 시즌 끝난 경기마다, <strong>그 경기 전날까지의 결과만으로</strong> 학습한 모델이 낸 예측을 실제 결과와 비교했어요. ' +
      '가장 확률이 높은 결과(홈승·무승부·원정승)가 맞으면 적중이에요. 끝난 경기 카드에서도 경기별 적중 여부를 볼 수 있어요.</p></details>';
  }

  // ---------- 그리기 ----------
  function nextMatchDate(from) {
    var ks = Object.keys(state.byDate).sort().filter(function (k) { return k > from; });
    return ks.length ? ks[0] : null;
  }

  function footHtml() {
    var base = state.baseKey
      ? '<p class="data-note"><strong>데이터 기준일: ' + parts(state.baseKey).y + '년 ' + longLabel(state.baseKey) + '</strong><br>' +
        '이날까지의 경기 결과만 반영돼 있어요. 그 뒤에 열린 경기는 "결과 미반영"으로 보여요.</p>'
      : '<p class="data-note"><strong>데이터 기준일: 없음</strong><br>아직 반영된 경기 결과가 없어요.</p>';
    return base + '<p class="data-note disclaimer-note">' + KC.DISCLAIMER + '</p>';
  }

  function render(scrollStrip) {
    // '내 팀만 보기'인데 고른 팀이 없으면 안내 화면
    if (state.onlyFav && !KC.favs.list().some(function (k) { return k.indexOf(state.comp.id + ':') === 0; })) {
      body().innerHTML =
        '<div class="empty"><p><strong>아직 고른 팀이 없어요.</strong></p>' +
        '<p>응원 팀을 고르면 그 팀 경기만 모아 볼 수 있어요.</p>' +
        '<button type="button" class="btn" id="go-myteam">응원 팀 고르러 가기</button> ' +
        '<button type="button" class="btn btn-ghost" id="show-all">전체 경기 보기</button></div>' + footHtml();
      document.getElementById('go-myteam').addEventListener('click', function () { KC.showView('myteam'); });
      document.getElementById('show-all').addEventListener('click', function () {
        state.onlyFav = false;
        document.getElementById('only-fav').checked = false;
        KC.storage.set(ONLY_FAV_KEY, false);
        rebuild(true);
      });
      return;
    }

    var today = dateKey(Date.now());
    var strip = state.dates.map(function (k) {
      var p = parts(k);
      var has = !!state.byDate[k];
      var cls = 'day' + (k === state.date ? ' active' : '') + (has ? '' : ' empty-day') + (k === today ? ' today' : '');
      return '<button type="button" class="' + cls + '" data-date="' + k + '" aria-label="' + longLabel(k) + (k === today ? ' 오늘' : '') + '">' +
        '<span class="day-w">' + (k === today ? '오늘' : KC.WEEKDAY[p.w]) + '</span>' +
        '<span class="day-n">' + p.d + '</span>' +
        '<span class="day-m">' + p.m + '월</span></button>';
    }).join('');

    var list = state.byDate[state.date] || [];
    var main;
    if (list.length) {
      main = '<ul class="match-list">' + list.map(function (m) { return KC.card(m, { focus: state.focusTeam }); }).join('') + '</ul>';
    } else {
      var nxt = nextMatchDate(state.date);
      main = '<div class="empty"><p>' + (state.onlyFav ? '이 날은 내 팀 경기가 없어요.' : '이 날은 경기가 없어요.') + '</p>' +
        (nxt ? '<button type="button" class="btn" data-goto="' + nxt + '">다음 경기일로 이동 (' + longLabel(nxt) + ')</button>'
             : '<p>이후 예정된 경기도 없어요.</p>') + '</div>';
    }

    // 다시 그리기 전 날짜 줄 위치를 기억해 두었다가, 그 자리에서 고른 날짜가 가운데로 부드럽게 움직이게 한다
    var oldStrip = body().querySelector('.day-strip');
    var oldLeft = oldStrip ? oldStrip.scrollLeft : null;

    body().innerHTML = picksHtml() + accHtml() +
      '<div class="day-strip" role="tablist" aria-label="날짜 선택">' + strip + '</div>' +
      '<div class="day-head"><h2 class="day-title">' + longLabel(state.date) + '<small> · 경기 ' + list.length + '개' +
      (state.onlyFav ? ' (내 팀)' : '') + '</small></h2>' +
      '<button type="button" class="today-btn" id="go-today"' + (state.date === today ? ' hidden' : '') +
      ' aria-label="오늘 경기 보기">오늘</button></div>' + main + footHtml();

    var stripEl = body().querySelector('.day-strip');
    var accEl = body().querySelector('.acc');  // 날짜를 바꿔 다시 그려도 펼친 상태를 유지
    if (accEl) accEl.addEventListener('toggle', function () { state.accOpen = accEl.open; });
    stripEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-date]');
      if (b) moveTo(b.dataset.date);
    });
    var go = body().querySelector('[data-goto]');
    if (go) go.addEventListener('click', function () { moveTo(go.dataset.goto); });
    document.getElementById('go-today').addEventListener('click', function () { moveTo(today); });

    // 고른 날짜를 날짜 줄 가운데로 (처음 열 때는 바로, 날짜를 바꿀 때는 부드럽게)
    if (oldLeft !== null) stripEl.scrollLeft = oldLeft;
    centerActive(stripEl, oldLeft !== null && scrollStrip);
  }

  function moveTo(k) {
    state.date = k;
    state.focusTeam = null;
    render(true);
  }

  function centerActive(stripEl, smooth) {
    var act = stripEl.querySelector('.day.active');
    if (!act) return;
    var s = stripEl.getBoundingClientRect(), a = act.getBoundingClientRect();
    var left = stripEl.scrollLeft + (a.left - s.left) - (s.width - a.width) / 2;
    // 멀리 떨어진 날짜(화면 두 칸 넘게)는 바로 이동, 가까우면 부드럽게
    if (Math.abs(left - stripEl.scrollLeft) > s.width * 2) smooth = false;
    if (smooth && stripEl.scrollTo) stripEl.scrollTo({ left: left, behavior: 'smooth' });
    else stripEl.scrollLeft = left;
  }

  // 다른 화면(선수 상세 등)에서 "이 팀의 다음 경기"로 이동할 때 쓴다.
  // 그 팀의 다음 예정 경기 날짜로 이동해 그 팀 경기를 강조한다. 예정 경기가 없으면 false.
  KC.showTeamSchedule = function (compId, teamId) {
    if (!state.comp || state.comp.id !== compId || !state.all.length) return false;
    var now = Date.now();
    var next = state.all.filter(function (m) {
      return (m.home === teamId || m.away === teamId) && m.status !== 'finished' && Date.parse(m.utc) >= now;
    })[0];
    if (!next) return false;
    state.onlyFav = false;
    var box = document.getElementById('only-fav');
    if (box) box.checked = false;
    KC.storage.set(ONLY_FAV_KEY, false);
    state.focusTeam = teamId;
    rebuild(true);
    state.date = dateKey(Date.parse(next.utc));
    render(true);
    KC.showView('schedule');
    return true;
  };

  // ---------- 시작 ----------
  if (renderShell()) selectComp(KC.competitions()[0].id);
})();
