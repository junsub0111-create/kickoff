// 검색 탭: "선수 검색"(이름 부분 일치 + 2글자 n-gram 유사도, 팀·포지션 필터, 선수 상세)과
// "팀 검색"(팀 이름 검색 → 팀 정보: 순위·감독·홈구장·인스타그램 링크·선수단) 두 가지를 위쪽 버튼으로 바꾼다
// 선수 데이터는 공개 정보(이름, 팀, 포지션, 국적, 등번호)만 쓴다. 사진·생년월일은 쓰지 않는다.
(function () {
  'use strict';

  var KC = window.KC;
  var esc = KC.esc;
  var root = document.getElementById('view-players');
  var POS = { GK: '골키퍼', DF: '수비수', MF: '미드필더', FW: '공격수', '?': '포지션 미정' };
  var PAGE = 30;                 // 한 번에 보여줄 결과 수
  var FUZZY_MIN = 0.7;         // 이 값 이상이면 "비슷한 이름"으로 보여준다
  var SUGGEST_MIN = 0.6;         // 결과가 하나도 없을 때 "혹시 ○○ 선수인가요?"로 제안하는 기준
  var st = { compId: null, d: null, players: [], q: '', team: '', pos: '', limit: PAGE, mode: 'player', tq: '' };

  // ---------- 글자 다루기 ----------
  // 영문: 악센트 제거 + 소문자 + 글자·숫자만 (예: "Ødegaard" → "odegaard")
  function fold(s) {
    // 한글은 NFD로 풀리면 자모로 쪼개지므로, 한글이 아닌 부분만 악센트를 벗긴다
    return String(s).replace(/[^가-힣]+/g, function (seg) {
      return seg.normalize('NFD').replace(/[̀-ͯ]/g, '');
    })
      .replace(/ø/gi, 'o').replace(/æ/gi, 'ae').replace(/ß/g, 'ss').replace(/đ/gi, 'd').replace(/ł/gi, 'l')
      .toLowerCase().replace(/[^a-z0-9가-힣\s]/g, ' ');
  }

  // 한글 → 로마자(발음 기준 근사). 영문 이름과 비교하려는 용도라 정확한 표기법일 필요는 없다.
  var CHO = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
  var JUNG = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
  var JONG = ['', 'g', 'kk', 'gs', 'n', 'nj', 'nh', 'd', 'l', 'lg', 'lm', 'lb', 'ls', 'lt', 'lp', 'lh', 'm', 'b', 'bs', 's', 'ss', 'ng', 'j', 'ch', 'k', 't', 'p', 'h'];
  function romanize(s) {
    return s.replace(/[가-힣]/g, function (c) {
      var i = c.charCodeAt(0) - 0xac00;
      return CHO[Math.floor(i / 588)] + JUNG[Math.floor((i % 588) / 28)] + JONG[i % 28];
    });
  }
  // 영문 표기 차이를 줄이는 대충의 통일 (사카 ≈ Saka, 호날두 ≈ Ronaldo 등)
  // r/l, p/f/v/b 같은 한글로 구분이 안 되는 소리는 한 글자로 합친다.
  function unify(s) {
    return s.replace(/ph/g, 'f').replace(/ck|c(?=[aouk])/g, 'k').replace(/q/g, 'k').replace(/w/g, 'u')
      .replace(/x/g, 'ks').replace(/z/g, 'j').replace(/y/g, 'i').replace(/r/g, 'l').replace(/[pfv]/g, 'b')
      .replace(/(.)\1+/g, '$1').replace(/h/g, '');
  }
  // 비교용 문자열: 공백 없이 이어 붙인 것(full)과 단어별(tokens)
  // raw: 합치기 전 길이. 너무 많이 줄어든 짧은 검색어가 엉뚱한 이름에 부분 일치하는 걸 막는 데 쓴다.
  // heavy가 true(한글 검색)일 때만 발음 기준 통일을 적용한다. 영문끼리는 글자를 그대로 비교해 엉뚱한 이름이 섞이지 않게 한다.
  function prep(s, heavy) {
    var base = fold(s);
    if (heavy) base = romanize(base);
    var f = heavy ? unify(base) : base;
    var tokens = f.split(/\s+/).filter(Boolean);
    return { full: tokens.join(''), tokens: tokens, raw: base.replace(/\s+/g, '').length };
  }

  // 2글자 n-gram(바이그램) 집합과 Dice 유사도
  function bigrams(s) {
    if (s.length < 2) return s ? [s] : [];
    var out = {};
    for (var i = 0; i < s.length - 1; i++) out[s.slice(i, i + 2)] = 1;
    return Object.keys(out);
  }
  function dice(a, b) {
    var A = bigrams(a), B = bigrams(b);
    if (!A.length || !B.length) return 0;
    var set = {}, hit = 0;
    B.forEach(function (g) { set[g] = 1; });
    A.forEach(function (g) { if (set[g]) hit++; });
    return 2 * hit / (A.length + B.length);
  }

  // 한 선수의 점수: exact(부분 일치)이면 1 이상, 아니면 n-gram 유사도(0~1)
  function score(q, p) {
    var best = 0;
    var pn = q.heavy ? p._n : p._l;
    var full = pn.full;
    var reliable = q.full.length >= 3 || q.full.length >= 0.6 * q.raw;
    if (q.heavy && p._k && q.kor && p._k.indexOf(q.kor) >= 0) return { s: 2, exact: true }; // 한글 표기에 그대로 들어 있음
    if (reliable && full.indexOf(q.full) >= 0) {
      var startsToken = pn.tokens.some(function (t) { return t.indexOf(q.full) === 0; });
      return { s: startsToken ? 2 : 1.5, exact: true };
    }
    if (q.full.length < 3) return { s: 0, exact: false }; // 너무 짧은 검색어는 유사도로 찾지 않는다
    best = dice(q.full, full);
    pn.tokens.forEach(function (t) { best = Math.max(best, dice(q.full, t)); });
    // 여러 단어를 입력한 경우: 단어마다 가장 비슷한 이름 단어와 비교한 평균
    if (q.tokens.length > 1) {
      var sum = 0;
      q.tokens.forEach(function (qt) {
        var m = 0;
        pn.tokens.forEach(function (t) { m = Math.max(m, t.indexOf(qt) >= 0 ? 1 : dice(qt, t)); });
        sum += m;
      });
      best = Math.max(best, sum / q.tokens.length);
    }
    return { s: best, exact: false };
  }

  // ---------- 검색 ----------
  // 같은 선수를 언론마다 다르게 적는 한글 표기 → 데이터 표기
  var KO_SPELL = [[/[반판]\s*[데다]이크/g, '반 다이크'], [/데이크/g, '다이크']];

  function filtered() {
    return st.players.filter(function (p) {
      return (!st.team || p.team === st.team) && (!st.pos || p.pos === st.pos);
    });
  }

  function search() {
    var base = filtered();
    var qs = st.q.trim();
    if (!qs) {
      return { mode: 'list', exact: base.slice().sort(byName), fuzzy: [], suggest: null };
    }
    var heavy = /[가-힣]/.test(qs);
    // 한글 표기가 여러 가지로 쓰이는 이름 맞추기 (예: 반데이크·판데이크 → 데이터의 '반 다이크')
    KO_SPELL.forEach(function (x) { qs = qs.replace(x[0], x[1]); });
    var q = prep(qs, heavy);
    q.heavy = heavy;
    q.kor = qs.replace(/\s+/g, '');
    if (!q.full) return { mode: 'search', exact: [], fuzzy: [], suggest: null };
    var exact = [], fuzzy = [], bestLow = null;
    base.forEach(function (p) {
      var r = score(q, p);
      if (r.exact) exact.push({ p: p, s: r.s });
      else if (r.s >= FUZZY_MIN) fuzzy.push({ p: p, s: r.s });
      else if (r.s >= SUGGEST_MIN && (!bestLow || r.s > bestLow.s)) bestLow = { p: p, s: r.s };
    });
    exact.sort(function (a, b) { return b.s - a.s || byName(a.p, b.p); });
    fuzzy.sort(function (a, b) { return b.s - a.s || byName(a.p, b.p); });
    var out = { mode: 'search', exact: exact.map(function (x) { return x.p; }), fuzzy: fuzzy.map(function (x) { return x.p; }), suggest: null };
    if (!out.exact.length && !out.fuzzy.length) {
      // 필터에 가려진 선수까지 포함해 가장 비슷한 이름을 제안한다
      var cand = bestLow;
      st.players.forEach(function (p) {
        var r = score(q, p);
        if (!r.exact && r.s >= SUGGEST_MIN && (!cand || r.s > cand.s)) cand = { p: p, s: r.s };
      });
      out.suggest = cand ? cand.p : null;
    }
    return out;
  }
  function byName(a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; }

  // ---------- 화면 ----------
  function teamName(id) { return st.d.teams[id] ? st.d.teams[id].name : id; }

  function playerRow(p) {
    var t = st.d.teams[p.team];
    return '<li><button type="button" class="player" data-pid="' + esc(p.id) + '">' + KC.badge(t) +
      '<span class="pl-main"><strong class="pl-name">' + esc(p.ko || p.name) + '</strong>' +
      '<span class="pl-sub">' + (p.ko ? esc(p.name) + ' · ' : '') + esc(teamName(p.team)) + ' · ' + esc(POS[p.pos] || p.pos) +
      (p.no ? ' · ' + p.no + '번' : '') + '</span></span></button></li>';
  }

  function shell() {
    root.innerHTML =
      '<div class="search-switch" role="group" aria-label="검색 종류">' +
      '<button type="button" class="sw-btn" data-mode="player">👤 선수 검색</button>' +
      '<button type="button" class="sw-btn" data-mode="team">🛡️ 팀 검색</button></div>' +
      '<div id="tm-wrap" hidden><label class="pl-search"><span class="sr-only">팀 이름 검색</span>' +
      '<input id="tm-q" type="search" inputmode="search" autocomplete="off" placeholder="팀 이름 검색 (예: 토트넘, Spurs, ARS)"></label>' +
      '<div id="tm-body"></div></div>' +
      '<div id="pl-wrap"><div class="pl-controls">' +
      '<label class="pl-search"><span class="sr-only">선수 이름 검색</span>' +
      '<input id="pl-q" type="search" inputmode="search" autocomplete="off" placeholder="선수 이름 검색 (예: Van Dijk, 반데이크)"></label>' +
      '<div class="pl-filter"><label for="pl-team" class="sr-only">팀</label><select id="pl-team"></select></div>' +
      '<div class="comp-chips" id="pl-pos" role="group" aria-label="포지션"></div></div>' +
      '<div id="pl-body"></div></div>';
    root.querySelector('.search-switch').addEventListener('click', function (e) {
      var b = e.target.closest('[data-mode]');
      if (b) setMode(b.dataset.mode);
    });
    document.getElementById('tm-q').addEventListener('input', function (e) { st.tq = e.target.value; renderTeams(); });
    document.getElementById('pl-q').addEventListener('input', function (e) {
      st.q = e.target.value; st.limit = PAGE; renderList();
    });
    document.getElementById('pl-team').addEventListener('change', function (e) {
      st.team = e.target.value; st.limit = PAGE; renderList();
    });
    document.getElementById('pl-pos').addEventListener('click', function (e) {
      var b = e.target.closest('[data-pos]');
      if (!b) return;
      st.pos = b.dataset.pos; st.limit = PAGE; markPos(); renderList();
    });
    root.addEventListener('click', onClick);
  }

  function setMode(mode) {
    st.mode = mode === 'team' ? 'team' : 'player';
    root.querySelectorAll('.sw-btn').forEach(function (b) {
      var on = b.dataset.mode === st.mode;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    document.getElementById('tm-wrap').hidden = st.mode !== 'team';
    document.getElementById('pl-wrap').hidden = st.mode !== 'player';
    if (st.mode === 'team') renderTeams();
  }

  // ---------- 팀 검색 ----------
  function currentTeams() {
    return Object.keys(st.d.teams).map(function (k) { return st.d.teams[k]; }).filter(function (t) { return t.current; });
  }
  function rankMap() {
    var m = {};
    KC.standingsOf(st.d, st.d.comp.season).forEach(function (r, i) { r.rank = i + 1; m[r.id] = r; });
    return m;
  }
  // 한글 이름(띄어쓰기 무시) 부분 일치, 영문 이름·약칭 부분 일치, 아니면 n-gram 유사도
  var TEAM_ALIAS = { 'tottenham-hotspur': 'spurs', 'manchester-united': 'man utd manu 맨유', 'manchester-city': 'man city 맨시티',
    'nottingham-forest': 'forest 노팅엄', 'brighton-and-hove-albion': 'brighton', 'newcastle-united': 'newcastle 뉴캐슬',
    'wolverhampton-wanderers': 'wolves', 'west-ham-united': 'west ham' };
  function teamScore(q, t) {
    var hay = [t.name, t.en || '', t.short || '', TEAM_ALIAS[t.id] || ''].join(' ');
    var qk = q.replace(/\s+/g, '').toLowerCase();
    if (hay.replace(/\s+/g, '').toLowerCase().indexOf(qk) >= 0) return 2;
    var qp = prep(q, /[가-힣]/.test(q)).full, best = 0;
    [t.name, t.en || '', TEAM_ALIAS[t.id] || ''].forEach(function (h) {
      h.split(/\s+/).concat([h]).forEach(function (w) { if (w) best = Math.max(best, dice(qp, prep(w, /[가-힣]/.test(q)).full)); });
    });
    return best;
  }
  function renderTeams() {
    var body = document.getElementById('tm-body');
    var ranks = rankMap(), q = st.tq.trim();
    var list = currentTeams().map(function (t) { return { t: t, s: q ? teamScore(q, t) : 2, r: ranks[t.id] }; })
      .filter(function (x) { return x.s >= FUZZY_MIN; });
    // 정확히 맞는 팀이 없을 때는 가장 비슷한 팀과 점수 차이가 작은 팀만 남긴다 (오타 하나에 엉뚱한 팀이 섞이지 않게)
    var top = Math.max.apply(null, list.map(function (x) { return x.s; }).concat([0]));
    if (top < 2) list = list.filter(function (x) { return x.s >= top - 0.05; });
    list = list
      .sort(function (a, b) { return (b.s >= 2) - (a.s >= 2) || ((a.r ? a.r.rank : 99) - (b.r ? b.r.rank : 99)); });
    if (!list.length) {
      body.innerHTML = '<div class="empty"><p><strong>"' + esc(q) + '"에 맞는 팀이 없어요.</strong></p>' +
        '<p>한글(토트넘)이나 영문(Tottenham), 약칭(TOT)으로 찾아보세요.</p>' +
        '<button type="button" class="btn btn-ghost" id="tm-reset">전체 팀 보기</button></div>';
      document.getElementById('tm-reset').addEventListener('click', function () {
        st.tq = ''; document.getElementById('tm-q').value = ''; renderTeams();
      });
      return;
    }
    body.innerHTML = '<p class="pl-count">' + (q ? '"' + esc(q) + '" 검색 결과 ' + list.length + '팀' : '이번 시즌 ' + list.length + '팀 · 순위순') + '</p>' +
      '<ul class="pl-list">' + list.map(function (x) {
        var t = x.t, r = x.r;
        return '<li><button type="button" class="player tm-row" data-team-info="' + esc(t.id) + '">' +
          '<span class="tm-rank">' + (r ? r.rank : '-') + '</span>' + KC.badge(t) +
          '<span class="pl-main"><strong class="pl-name">' + esc(t.name) + '</strong>' +
          '<span class="pl-sub">' + esc(t.en || '') + (r ? ' · 승점 ' + r.pts : '') + '</span></span>' +
          '<span class="tm-go" aria-hidden="true">›</span></button></li>';
      }).join('') + '</ul>';
  }

  // ---------- 팀 정보 ----------
  function openTeamInfo(teamId, trigger) {
    var t = st.d.teams[teamId];
    if (!t) return;
    var r = rankMap()[teamId];
    var total = currentTeams().length;
    var link = ((window.DATA[st.compId] || {}).teamLinks || {})[teamId];
    var venue = KC.venueText(st.compId, teamId);
    var squad = st.players.filter(function (p) { return p.team === teamId; });
    var groups = ['GK', 'DF', 'MF', 'FW', '?'].map(function (k) {
      var ps = squad.filter(function (p) { return (p.pos || '?') === k; })
        .sort(function (a, b) { return (a.no == null ? 999 : a.no) - (b.no == null ? 999 : b.no) || byName(a, b); });
      if (!ps.length) return '';
      return '<h4 class="tm-pos">' + esc(POS[k]) + ' <small>' + ps.length + '명</small></h4><ul class="tm-squad">' + ps.map(function (p) {
        return '<li><button type="button" class="tm-pl" data-sheet-pid="' + esc(p.id) + '"><span class="tm-no">' + (p.no != null ? p.no : '-') + '</span>' +
          '<span class="tm-plname">' + esc(p.ko || p.name) + (p.nation ? ' <small>' + esc(p.nation) + '</small>' : '') + '</span></button></li>';
      }).join('') + '</ul>';
    }).join('');
    var rec = r && r.p ? '<dd><strong>' + r.rank + '위</strong> / ' + total + '팀 · 승점 ' + r.pts + '<br><small>' + esc(st.d.comp.season) + ' 시즌 ' + r.p + '경기 ' + r.w + '승 ' + r.d + '무 ' + r.l + '패 · 득실 ' +
      (r.gf - r.ga > 0 ? '+' : '') + (r.gf - r.ga) + '</small></dd>' : '<dd>아직 끝난 경기가 없어요</dd>';
    var info =
      '<dl class="pl-facts">' +
      '<dt>순위</dt>' + rec +
      '<dt>감독</dt><dd>' + (t.manager ? esc(t.manager) : '정보 없음') + '</dd>' +
      (venue ? '<dt>홈구장</dt><dd>' + esc(venue) + '</dd>' : '') + '</dl>' +
      (link && link.instagram ? '<a class="btn btn-insta" href="https://www.instagram.com/' + encodeURIComponent(link.instagram) + '/" target="_blank" rel="noopener noreferrer">' +
        '<span aria-hidden="true">📷</span> 공식 인스타그램 @' + esc(link.instagram) + '</a>' : '') +
      '<div class="tm-actions"><button type="button" class="btn" data-next-team="' + esc(teamId) + '">다음 경기 보기</button>' +
      ' <button type="button" class="btn btn-ghost" data-kit-team="' + esc(st.compId + ':' + teamId) + '">유니폼 보기</button></div>' +
      '<h3 class="sheet-h">선수단 <small>' + squad.length + '명 · 누르면 선수 정보</small></h3>' +
      (groups || '<p class="goals-none">선수 명단이 아직 없어요.</p>');
    // 사용자 결정(2026-12-09): 인스타그램 출처 안내는 시트에서 숨긴다(앱 하단·README에는 남김)
    var tabs = [['info', '정보', info], ['stats', '시즌 통계', seasonStatsHtml(teamId)], ['xi', '라인업', seasonXiHtml(teamId, t)], ['news', '뉴스', newsHtml(teamId)]];
    var html =
      '<div class="tm-head">' + KC.badge(t) + '<div><h2 class="sheet-title">' + esc(t.name) + '</h2>' +
      (t.en ? '<p class="sheet-when">' + esc(t.en) + '</p>' : '') + '</div></div>' +
      '<div class="md-tabs tm-tabs" role="tablist" aria-label="팀 정보">' + tabs.map(function (x, i) {
        return '<button type="button" role="tab" class="md-tab' + (i ? '' : ' on') + '" id="tmt-' + x[0] + '" aria-controls="tmp-' + x[0] +
          '" aria-selected="' + (i ? 'false' : 'true') + '">' + x[1] + '</button>';
      }).join('') + '</div>' +
      tabs.map(function (x, i) {
        return '<div class="md-panel" role="tabpanel" id="tmp-' + x[0] + '" aria-labelledby="tmt-' + x[0] + '"' + (i ? ' hidden' : '') + '>' + x[2] + '</div>';
      }).join('') +
      '<button type="button" class="btn btn-ghost sheet-close" data-close="1">닫기</button>';
    KC.showSheet(html, trigger, '팀 정보');
    var body = document.querySelector('.sheet-body');
    if (body && KC.bindTabs) KC.bindTabs(body);
  }

  // ---------- 팀 시즌 통계: 전체·홈·원정 성적, 득점·어시스트 순위, 평균 점유율, 무실점 ----------
  function seasonMatchesOf(teamId) {
    var season = st.d.comp.season;
    return st.d.all.filter(function (m) {
      return m.season === season && (m.home === teamId || m.away === teamId) && m.status === 'finished' && m.score;
    }).sort(function (a, b) { return a.utc < b.utc ? -1 : 1; });
  }
  function seasonStatsHtml(teamId) {
    var ms = seasonMatchesOf(teamId);
    if (!ms.length) return '<p class="goals-none">이번 시즌 끝난 경기가 아직 없어요.</p>';
    function blank() { return { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, cs: 0 }; }
    var rec = { all: blank(), home: blank(), away: blank() };
    var det = (window.DATA[st.compId] || {}).details || {};
    var goals = (window.DATA[st.compId] || {}).goals || {};
    var poss = [], scorers = {}, assists = {}, astGames = 0;
    ms.forEach(function (m) {
      var home = m.home === teamId, f = home ? m.score[0] : m.score[1], a = home ? m.score[1] : m.score[0];
      [rec.all, home ? rec.home : rec.away].forEach(function (r) {
        r.p++; r.gf += f; r.ga += a;
        if (f > a) r.w++; else if (f < a) r.l++; else r.d++;
        if (a === 0) r.cs++;
      });
      var d = det[m.id];
      if (d && d.stats) d.stats.forEach(function (x) { if (/점유율/.test(x[0])) poss.push(home ? +x[1] : +x[2]); });
      // 어시스트: 경기 상세(라인업)의 이벤트 기록에서 우리 팀 선수의 'a'를 센다
      var side = d && d[home ? 'home' : 'away'];
      if (side && side.ev) {
        astGames++;
        var names = {};
        (side.start || []).concat(side.subs || []).forEach(function (pl) { names[pl[0]] = pl[1]; });
        Object.keys(side.ev).forEach(function (no) {
          side.ev[no].forEach(function (e) {
            if (e[0] !== 'a' || !names[no]) return;
            assists[names[no]] = (assists[names[no]] || 0) + 1;
          });
        });
      }
      (goals[m.id] || []).forEach(function (g) {
        if (g.s !== (home ? 0 : 1) || g.k === 'og') return;   // 자책골은 상대 선수라 득점 순위에서 뺀다
        var k = g.ko || g.n;
        scorers[k] = (scorers[k] || 0) + 1;
      });
    });
    function row(label, r) {
      var gd = r.gf - r.ga;
      return '<tr><th scope="row">' + label + '</th><td>' + r.p + '</td><td>' + r.w + '</td><td>' + r.d + '</td><td>' + r.l + '</td>' +
        '<td>' + r.gf + ':' + r.ga + '</td><td class="' + (gd > 0 ? 'pos' : gd < 0 ? 'neg' : '') + '">' + (gd > 0 ? '+' : '') + gd + '</td><td>' + (r.w * 3 + r.d) + '</td></tr>';
    }
    function pct(r) { return r.p ? Math.round(r.w * 100 / r.p) : 0; }
    function top5(o) {
      return Object.keys(o).map(function (k) { return [k, o[k]]; })
        .sort(function (x, y) { return y[1] - x[1] || (x[0] < y[0] ? -1 : 1); }).slice(0, 5);
    }
    var top = top5(scorers), topA = top5(assists);
    var avgPoss = poss.length ? Math.round(poss.reduce(function (x, y) { return x + y; }, 0) / poss.length) : null;
    return '<table class="ts-table"><caption class="sr-only">' + esc(st.d.comp.season) + ' 시즌 성적</caption>' +
      '<thead><tr><th scope="col"></th><th scope="col">경기</th><th scope="col">승</th><th scope="col">무</th><th scope="col">패</th>' +
      '<th scope="col">득:실</th><th scope="col">득실</th><th scope="col">승점</th></tr></thead><tbody>' +
      row('전체', rec.all) + row('홈', rec.home) + row('원정', rec.away) + '</tbody></table>' +
      '<ul class="ts-cards">' +
      '<li><b>' + pct(rec.home) + '%</b><span>홈 승률</span></li>' +
      '<li><b>' + pct(rec.away) + '%</b><span>원정 승률</span></li>' +
      '<li><b>' + (rec.all.gf / rec.all.p).toFixed(1) + '</b><span>경기당 득점</span></li>' +
      '<li><b>' + (rec.all.ga / rec.all.p).toFixed(1) + '</b><span>경기당 실점</span></li>' +
      '<li><b>' + rec.all.cs + '</b><span>무실점 경기</span></li>' +
      (avgPoss != null ? '<li><b>' + avgPoss + '%</b><span>평균 점유율</span></li>' : '') + '</ul>' +
      (top.length ? '<h3 class="sheet-h">팀 득점 순위</h3><ol class="ts-scorers">' + top.map(function (x) {
        return '<li><span>' + esc(x[0]) + '</span><b>' + x[1] + '골</b></li>';
      }).join('') + '</ol>' : '') +
      (topA.length ? '<h3 class="sheet-h">팀 어시스트 순위</h3><ol class="ts-scorers">' + topA.map(function (x) {
        return '<li><span>' + esc(x[0]) + '</span><b>' + x[1] + '개</b></li>';
      }).join('') + '</ol>' : '') +
      '<p class="goals-src">' + esc(st.d.comp.season) + ' 시즌 끝난 ' + rec.all.p + '경기 기준. 득점 순위는 기록이 있는 경기만 세요(자책골 제외). ' +
      '어시스트 순위는 라인업 기록이 있는 ' + astGames + '경기에서 세요.</p>';
  }

  // ---------- 시즌 라인업: 가장 많이 쓴 포메이션에서 자리별로 가장 많이 선발로 나온 선수 ----------
  function seasonXiHtml(teamId, team) {
    var det = (window.DATA[st.compId] || {}).details || {};
    var sides = [];
    seasonMatchesOf(teamId).forEach(function (m) {
      var d = det[m.id];
      var side = d && (m.home === teamId ? d.home : d.away);
      if (side && side.start && side.start.length === 11) sides.push(side);
    });
    if (!sides.length) return '<p class="goals-none">라인업 기록이 있는 경기가 아직 없어요.</p>';
    var starts = {}, names = {}, forms = {};
    sides.forEach(function (s) {
      forms[s.formation] = (forms[s.formation] || 0) + 1;
      s.start.forEach(function (p) { starts[p[0]] = (starts[p[0]] || 0) + 1; names[p[0]] = p[1] || names[p[0]]; });
    });
    var form = Object.keys(forms).sort(function (a, b) { return forms[b] - forms[a]; })[0];
    var nums = form.split('-').map(Number);
    if (nums.reduce(function (x, y) { return x + y; }, 0) !== 10) return '<p class="goals-none">포메이션 정보를 읽지 못했어요.</p>';
    // 경기마다 줄별 등번호 [[GK], [수비…], …]
    var games = sides.filter(function (s) { return s.formation === form; }).map(function (s) {
      var i = 0;
      return [1].concat(nums).map(function (n) { var row = s.start.slice(i, i + n).map(function (p) { return p[0]; }); i += n; return row; });
    });
    // 줄 순서(왼쪽→오른쪽)는 수집할 때 tools/fetch_match_details.py의 fix_orientation이 경기마다 맞춰 둔다
    // 자리(줄, 순서)마다 등번호별 선발 횟수
    var slot = {};
    games.forEach(function (g) {
      g.forEach(function (row, r) {
        row.forEach(function (no, k) {
          var key = r + ':' + k;
          slot[key] = slot[key] || {};
          slot[key][no] = (slot[key][no] || 0) + 1;
        });
      });
    });
    // 횟수가 많은 (자리, 선수) 짝부터 채운다. 한 선수는 한 자리만
    var pairs = [];
    Object.keys(slot).forEach(function (key) { Object.keys(slot[key]).forEach(function (no) { pairs.push([key, +no, slot[key][no]]); }); });
    pairs.sort(function (a, b) { return b[2] - a[2] || (starts[b[1]] || 0) - (starts[a[1]] || 0); });
    var pick = {}, used = {};
    pairs.forEach(function (x) { if (!pick[x[0]] && !used[x[1]]) { pick[x[0]] = x[1]; used[x[1]] = 1; } });
    var rows = [1].concat(nums), html = '';
    rows.forEach(function (n, r) {
      var top = 90 - r * (80 / (rows.length - 1));     // 골키퍼가 맨 아래
      for (var k = 0; k < n; k++) {
        var no = pick[r + ':' + k];
        if (no == null) continue;
        var nm = names[no] || String(no);
        // 성만 보여 주되 "반 더 벤", "반 헤케"처럼 성 앞 접두어(반·판·더·데·디·드)는 같이 둔다
        var w = nm.split(' '), cut = w.length - 1;
        for (var j = 1; j < w.length - 1; j++) { if (/^(반|판|더|데|디|드)$/.test(w[j])) { cut = j; break; } }
        w = [w.slice(cut).join(' ')];
        html += '<div class="lu-p home" style="top:' + top + '%;left:' + ((k + 1) * 100 / (n + 1)) + '%">' +
          '<span class="lu-no">' + no + '</span><span class="lu-nm">' + esc(w[w.length - 1]) + '</span>' +
          '<span class="lu-cnt" title="시즌 선발 ' + (starts[no] || 0) + '경기">' + (starts[no] || 0) + '</span></div>';
      }
    });
    var list = Object.keys(starts).map(Number).sort(function (a, b) { return starts[b] - starts[a]; }).slice(0, 11);
    return '<p class="xi-head"><strong>' + esc(form) + '</strong> · ' + forms[form] + '경기 사용 <small>(라인업 기록 ' + sides.length + '경기)</small></p>' +
      '<div class="lu-pitch xi-pitch" role="img" aria-label="' + esc(team.name + ' 시즌 대표 라인업 ' + form) + '">' +
      '<div class="lu-line mid"></div><div class="lu-circle"></div><div class="lu-box bottom"></div>' + html + '</div>' +
      '<p class="goals-src">자리마다 이번 시즌 그 자리에 가장 많이 선발로 나온 선수예요. 오른쪽 위 숫자는 시즌 선발 경기 수.</p>' +
      '<h3 class="sheet-h">선발 출전이 많은 선수</h3><ol class="ts-scorers">' + list.map(function (no) {
        return '<li><span>' + no + ' ' + esc(names[no] || '') + '</span><b>' + starts[no] + '경기</b></li>';
      }).join('') + '</ol>';
  }

  // ---------- 팀 뉴스: 자동 갱신 때 받아 둔 제목·링크 (앱은 불러오지 않고 링크만) ----------
  // 한국 뉴스(구글 뉴스 검색으로 모은 국내 언론사 기사)를 먼저, 해외 뉴스(BBC Sport)를 그다음에 보여 준다.
  function newsHtml(teamId) {
    var list = (((window.DATA[st.compId] || {}).news) || {})[teamId] || [];
    if (!list.length) return '<p class="goals-none">이 팀의 뉴스가 아직 없어요.</p>';
    var ko = list.filter(function (n) { return n.l === 'ko'; });
    var en = list.filter(function (n) { return n.l !== 'ko'; });
    function items(arr, lang) {
      return '<ul class="news-list">' + arr.map(function (n) {
        var when = n.utc ? KC.longLabel(KC.dateKey(Date.parse(n.utc))) + ' ' + KC.timeText(n.utc) : '';
        return '<li><a class="news-item" href="' + esc(n.u) + '" target="_blank" rel="noopener noreferrer">' +
          '<span class="news-t" lang="' + lang + '">' + esc(n.t) + '</span><span class="news-w">' + esc(when) + ' · ' + esc(n.s || 'BBC Sport') + ' ↗</span></a></li>';
      }).join('') + '</ul>';
    }
    return '<h3 class="sheet-h">한국 뉴스</h3>' +
      (ko.length ? items(ko, 'ko') : '<p class="goals-none">최근 2주 동안 이 팀의 한국 기사를 찾지 못했어요. 아래 해외 뉴스를 확인해 보세요.</p>') +
      (en.length ? '<h3 class="sheet-h">해외 뉴스 <span class="news-sub">BBC Sport · 영어</span></h3>' + items(en, 'en') : '') +
      '<p class="goals-src">한국 뉴스는 구글 뉴스 검색으로 모은 각 언론사 기사, 해외 뉴스는 BBC Sport 기사예요. 제목을 누르면 기사 페이지로 이동해요.</p>';
  }

  function fillFilters() {
    var d = st.d;
    var teams = Object.keys(d.teams).map(function (k) { return d.teams[k]; })
      .filter(function (t) { return t.current; })
      .sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    document.getElementById('pl-team').innerHTML = '<option value="">모든 팀</option>' +
      teams.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>'; }).join('');
    document.getElementById('pl-pos').innerHTML = [['', '전체']].concat(['GK', 'DF', 'MF', 'FW'].map(function (k) { return [k, POS[k]]; }))
      .map(function (x) { return '<button type="button" class="chip chip-sm" data-pos="' + x[0] + '">' + x[1] + '</button>'; }).join('');
    markPos();
  }

  function markPos() {
    document.querySelectorAll('#pl-pos .chip').forEach(function (b) {
      var on = b.dataset.pos === st.pos;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function featuredHtml() {
    var f = (window.DATA && window.DATA[st.compId] && window.DATA[st.compId].featured) || {};
    var ids = Object.keys(f).filter(function (k) { return st.d.teams[k]; });
    if (!ids.length) return '';
    return '<section class="featured"><h2 class="my-h">팀별 대표 선수</h2><ul class="feat-list">' + ids.map(function (k) {
      var x = f[k];
      return '<li class="feat">' + KC.badge(st.d.teams[k]) + '<span class="pl-main"><strong class="pl-name">' + esc(x.name) +
        '</strong><span class="pl-sub">' + esc(teamName(k)) + (x.pos ? ' · ' + esc(POS[x.pos] || x.pos) : '') + '</span>' +
        (x.intro ? '<span class="feat-intro">' + esc(x.intro) + '</span>' : '') + '</span></li>';
    }).join('') + '</ul></section>';
  }

  function renderList() {
    var body = document.getElementById('pl-body');
    if (!st.players.length) {
      body.innerHTML = '<div class="empty"><p><strong>선수 명단을 준비 중이에요.</strong></p>' +
        '<p>그동안 팀별 경기 일정과 AI 예측은 일정 탭에서 볼 수 있어요.</p>' +
        '<button type="button" class="btn" id="pl-go">일정 보러 가기</button></div>';
      document.getElementById('pl-go').addEventListener('click', function () { KC.showView('schedule'); });
      return;
    }
    var r = search();
    var html = '';
    if (r.mode === 'list') html += featuredHtml();
    var total = r.exact.length;
    if (r.mode === 'list') {
      html += '<p class="pl-count">선수 ' + total + '명</p>';
    } else if (total) {
      html += '<p class="pl-count">"' + esc(st.q.trim()) + '" 검색 결과 ' + total + '명</p>';
    }
    var shown = r.exact.slice(0, st.limit);
    if (shown.length) html += '<ul class="pl-list">' + shown.map(playerRow).join('') + '</ul>';
    if (r.exact.length > st.limit) {
      html += '<button type="button" class="btn btn-ghost pl-more" id="pl-more">더 보기 (' + (r.exact.length - st.limit) + '명 남음)</button>';
    }
    if (r.fuzzy.length) {
      html += '<h2 class="my-h pl-sim">비슷한 이름</h2><ul class="pl-list">' + r.fuzzy.slice(0, 10).map(playerRow).join('') + '</ul>';
    }
    if (r.mode === 'search' && !r.exact.length && !r.fuzzy.length) {
      html += '<div class="empty"><p><strong>"' + esc(st.q.trim()) + '"에 맞는 선수가 없어요.</strong></p>';
      if (r.suggest) {
        html += '<p>혹시 <strong>' + esc(r.suggest.name) + '</strong> 선수인가요?</p>' +
          '<button type="button" class="btn" data-suggest="' + esc(r.suggest.name) + '">' + esc(r.suggest.name) + ' 검색</button> ';
      } else {
        html += '<p>이름의 일부만 입력해 보세요. 영문(Van Dijk)이나 한글(반데이크) 모두 돼요.</p>';
      }
      if (st.team || st.pos) html += '<button type="button" class="btn btn-ghost" id="pl-reset">필터 풀기</button>';
      html += '</div>';
    }
    body.innerHTML = html;
  }

  function onClick(e) {
    var more = e.target.closest('#pl-more');
    if (more) { st.limit += PAGE; renderList(); return; }
    var sug = e.target.closest('[data-suggest]');
    if (sug) {
      st.q = sug.dataset.suggest; st.team = ''; st.pos = '';
      document.getElementById('pl-q').value = st.q;
      document.getElementById('pl-team').value = '';
      markPos(); renderList(); return;
    }
    if (e.target.closest('#pl-reset')) {
      st.team = ''; st.pos = ''; document.getElementById('pl-team').value = ''; markPos(); renderList(); return;
    }
    var row = e.target.closest('[data-pid]');
    if (row) { openDetail(row.dataset.pid, row); return; }
    var tr = e.target.closest('[data-team-info]');
    if (tr) openTeamInfo(tr.dataset.teamInfo, tr);
  }
  // 시트 안(팀 정보의 선수단, 선수 상세의 "팀 정보" 버튼)에서 서로 오가기
  document.addEventListener('click', function (e) {
    if (!st.d || !e.target.closest) return;
    var sp = e.target.closest('.sheet [data-sheet-pid]');
    if (sp) { openDetail(sp.dataset.sheetPid, sp); return; }
    var ti = e.target.closest('.sheet [data-team-info]');
    if (ti) openTeamInfo(ti.dataset.teamInfo, ti);
  });

  // ---------- 선수 상세 ----------
  function nextMatchOf(teamId) {
    var now = Date.now();
    return st.d.matches.filter(function (m) {
      return (m.home === teamId || m.away === teamId) && m.status !== 'finished' && Date.parse(m.utc) >= now;
    })[0] || null;
  }

  // 선수 경력 (data/epl/careers.js): 최신이 위. 임대는 표시하고, 신뢰도가 높지 않으면 안내를 붙인다. 경력이 없으면 영역을 숨긴다.
  function careerHtml(p) {
    var c = window.DATA && window.DATA[st.compId] && window.DATA[st.compId].careers && window.DATA[st.compId].careers[p.id];
    if (!c || !c.career || !c.career.length) return '';
    var rows = c.career.slice().sort(function (a, b) {
      return b.from - a.from || (b.to == null ? 9999 : b.to) - (a.to == null ? 9999 : a.to);
    }).map(function (e) {
      var yrs = e.to == null ? e.from + '~현재' : (e.to === e.from ? String(e.from) : e.from + '~' + e.to);
      return '<li><span class="cr-y">' + yrs + '</span><span class="cr-c">' + esc(e.club) + (e.loan ? ' <small>(임대)</small>' : '') + '</span></li>';
    }).join('');
    // 사용자 결정(2026-12-04): 정확도(신뢰도) 안내는 화면에 나타내지 않는다. 값은 careers.js에 conf로 남아 있다.
    return '<h3 class="sheet-h">경력</h3><ul class="career">' + rows + '</ul>';
  }

  function openDetail(pid, trigger) {
    var p = st.players.filter(function (x) { return x.id === pid; })[0];
    if (!p) return;
    var t = st.d.teams[p.team];
    var next = nextMatchOf(p.team);
    var nextText = '';
    if (next) {
      var opp = next.home === p.team ? next.away : next.home;
      nextText = '<p class="pl-next">다음 경기: ' + KC.longLabel(KC.dateKey(Date.parse(next.utc))) + ' ' + KC.timeText(next.utc) +
        ' · ' + (next.home === p.team ? '홈' : '원정') + ' vs ' + esc(teamName(opp)) + '</p>';
    }
    var html =
      '<h2 class="sheet-title">' + esc(p.ko || p.name) + '</h2>' + (p.ko ? '<p class="sheet-when">' + esc(p.name) + '</p>' : '') +
      '<div class="pl-detail-team">' + KC.badge(t) + '<span>' + esc(teamName(p.team)) + '</span></div>' +
      '<dl class="pl-facts">' +
      '<dt>포지션</dt><dd>' + esc(POS[p.pos] || p.pos) + (p.positions && p.positions.length ? ' (' + esc(p.positions.join(' / ')) + ')' : '') + '</dd>' +
      (p.nation ? '<dt>국적</dt><dd>' + esc(p.nation) + '</dd>' : '') +
      '<dt>등번호</dt><dd>' + (p.no ? p.no + '번' : '정보 없음') + '</dd></dl>' + careerHtml(p) + nextText +
      (next ? '<button type="button" class="btn sheet-next" data-next-team="' + esc(p.team) + '">이 팀의 다음 경기 보기</button>'
            : '<p class="pl-next">예정된 경기가 아직 없어요.</p>') +
      ' <button type="button" class="btn btn-ghost" data-team-info="' + esc(p.team) + '">팀 정보 보기</button>' +
      ' <button type="button" class="btn btn-ghost" data-kit-team="' + esc(st.compId + ':' + p.team) + '">이 팀 유니폼 보기</button>' +
      ' <button type="button" class="btn btn-ghost sheet-close" data-close="1">닫기</button>';
    KC.showSheet(html, trigger, '선수 상세');
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-next-team]');
    if (!b) return;
    KC.closeSheet();
    if (!KC.showTeamSchedule(st.compId, b.dataset.nextTeam)) KC.showView('schedule');
  });

  // ---------- 시작 ----------
  function load(compId) {
    st.compId = compId;
    KC.loadComp(compId).then(function (d) {
      st.d = d;
      // 선수 항목: id, teamId, name(영문), ko(한글), no(등번호), positions(세부 포지션), pos(GK|DF|MF|FW)
      st.players = ((window.DATA[compId] && window.DATA[compId].players) || []).map(function (p) {
        p.team = p.teamId;
        p._n = prep(p.name, true);
        p._l = prep(p.name, false);
        p._k = p.ko ? p.ko.replace(/\s+/g, '') : '';
        return p;
      });
      if (!st.players.length) {
        // 명단이 없으면 검색창 없이 안내만 보여준다
        root.innerHTML = '<div class="empty"><p><strong>선수 명단을 준비 중이에요.</strong></p>' +
          '<p>그동안 팀별 경기 일정과 AI 예측은 일정 탭에서 볼 수 있어요.</p>' +
          '<button type="button" class="btn" id="pl-go">일정 보러 가기</button></div>';
        document.getElementById('pl-go').addEventListener('click', function () { KC.showView('schedule'); });
        return;
      }
      shell();
      fillFilters();
      renderList();
      setMode(st.mode);
    }).catch(function () {
      root.innerHTML = '<div class="empty"><p>데이터 파일을 불러오지 못했어요.</p></div>';
    });
  }
  var comps = KC.competitions();
  if (comps.length) load(comps[0].id);

  // 테스트용 공개 함수 (화면에는 쓰이지 않음)
  KC._players = { prep: prep, dice: dice, romanize: romanize };
})();
