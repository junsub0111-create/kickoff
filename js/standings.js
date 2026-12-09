// 순위 탭: 끝난 경기 결과로 승점·득실차·득점·최근 5경기를 계산해 순위표를 만든다.
// 정렬 기준: 승점 → 득실차 → 다득점 → 팀 이름. 내 팀은 강조 표시한다.
// 순위표 아래에 리그 득점·어시스트 순위(5등까지, 동점은 같은 등수)를 보여 준다.
(function () {
  'use strict';

  var KC = window.KC;
  var esc = KC.esc;
  var root = document.getElementById('view-standings');
  var state = { compId: null, season: null, data: null };

  // 한 시즌의 끝난 경기로 팀별 기록을 계산한다
  function compute(seasonMatches) {
    var rows = {};
    function get(id) {
      return rows[id] || (rows[id] = { id: id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, form: [] });
    }
    seasonMatches.forEach(function (m) { get(m.home); get(m.away); }); // 아직 경기를 안 한 팀도 표에 올린다
    seasonMatches.filter(function (m) { return m.status === 'finished' && m.score; })
      .sort(function (a, b) { return a.utc < b.utc ? -1 : a.utc > b.utc ? 1 : 0; })
      .forEach(function (m) {
        var h = get(m.home), a = get(m.away), hg = m.score[0], ag = m.score[1];
        h.p++; a.p++;
        h.gf += hg; h.ga += ag; a.gf += ag; a.ga += hg;
        if (hg > ag) { h.w++; a.l++; h.pts += 3; h.form.push('W'); a.form.push('L'); }
        else if (hg < ag) { a.w++; h.l++; a.pts += 3; a.form.push('W'); h.form.push('L'); }
        else { h.d++; a.d++; h.pts++; a.pts++; h.form.push('D'); a.form.push('D'); }
      });
    return Object.keys(rows).map(function (k) { return rows[k]; });
  }

  function sortRows(list, teams) {
    function name(r) { return teams[r.id] ? teams[r.id].name : r.id; }
    return list.sort(function (x, y) {
      return (y.pts - x.pts) || ((y.gf - y.ga) - (x.gf - x.ga)) || (y.gf - x.gf) ||
        (name(x) < name(y) ? -1 : name(x) > name(y) ? 1 : 0);
    });
  }

  // 다른 화면(팀 정보)에서도 쓰도록 공개: 한 시즌의 정렬된 순위 줄 [{id, p, w, d, l, gf, ga, pts, form}]
  KC.standingsOf = function (d, season) {
    return sortRows(compute(d.all.filter(function (m) { return m.season === season; })), d.teams);
  };

  var FORM = { W: ['승', 'form-w', '승'], D: ['무', 'form-d', '무'], L: ['패', 'form-l', '패'] };
  function formHtml(form) {
    var last = form.slice(-5);
    if (!last.length) return '<span class="form-none">경기 전</span>';
    return '<span class="form" aria-label="최근 ' + last.length + '경기 ' +
      last.map(function (f) { return FORM[f][0]; }).join(' ') + '">' +
      last.map(function (f) { return '<i class="' + FORM[f][1] + '">' + FORM[f][2] + '</i>'; }).join('') + '</span>';
  }

  function shell() {
    var comps = KC.competitions();
    if (!comps.length) { root.innerHTML = '<div class="empty"><p>표시할 대회가 없어요.</p></div>'; return false; }
    root.innerHTML =
      '<div class="comp-chips" id="st-comps" role="tablist" aria-label="대회 선택">' +
      comps.map(function (c) { return '<button type="button" class="chip" data-comp="' + esc(c.id) + '">' + esc(c.name) + '</button>'; }).join('') +
      '</div><div class="comp-chips" id="st-seasons" aria-label="시즌 선택"></div><div id="st-body"></div>';
    document.getElementById('st-comps').addEventListener('click', function (e) {
      var b = e.target.closest('[data-comp]');
      if (b) select(b.dataset.comp, null);
    });
    document.getElementById('st-seasons').addEventListener('click', function (e) {
      var b = e.target.closest('[data-season]');
      if (b) { state.season = b.dataset.season; render(); }
    });
    KC.favs.onChange(function () { if (state.data) render(); });
    return true;
  }

  function select(compId, season) {
    state.compId = compId;
    document.getElementById('st-body').innerHTML = '<div class="empty"><p>순위를 계산하는 중이에요…</p></div>';
    KC.loadComp(compId).then(function (d) {
      state.data = d;
      state.season = season || d.comp.season;
      render();
    }).catch(function () {
      document.getElementById('st-body').innerHTML = '<div class="empty"><p>데이터 파일을 불러오지 못했어요.</p></div>';
    });
  }

  // ---------- 리그 개인 순위: 득점(위키백과 득점 기록)·어시스트(경기 상세 라인업 이벤트) ----------
  // 동점자는 같은 등수, 다음 등수는 1만 늘린다(dense rank: 1,1,2,3...). 5등까지 모두 보여 준다.
  var LB_MAX_RANK = 5;
  var LB_SHOW = 10;
  function denseTop(counts) {
    var arr = Object.keys(counts).map(function (k) { return counts[k]; })
      .sort(function (x, y) { return y.n - x.n || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0); });
    var out = [], rank = 0, prev = null;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i].n !== prev) { rank++; prev = arr[i].n; }
      if (rank > LB_MAX_RANK) break;
      arr[i].rank = rank;
      out.push(arr[i]);
    }
    return out;
  }
  function leadersHtml(d, fin) {
    var src = window.DATA[d.comp.id] || {};
    var goals = src.goals || {}, det = src.details || {};
    var sc = {}, as = {}, gGames = 0, aGames = 0;
    function add(o, name, team) {
      var k = team + '|' + name;
      (o[k] = o[k] || { name: name, team: team, n: 0 }).n++;
    }
    fin.forEach(function (m) {
      if (goals[m.id]) {
        gGames++;
        goals[m.id].forEach(function (g) {
          if (g.k === 'og') return; // 자책골은 개인 득점에서 뺀다
          add(sc, g.ko || g.n, g.s === 0 ? m.home : m.away);
        });
      }
      var dm = det[m.id];
      if (dm && dm.home && dm.home.ev) {
        aGames++;
        [['home', m.home], ['away', m.away]].forEach(function (pair) {
          var side = dm[pair[0]], names = {};
          (side.start || []).concat(side.subs || []).forEach(function (pl) { names[pl[0]] = pl[1]; });
          Object.keys(side.ev || {}).forEach(function (no) {
            side.ev[no].forEach(function (e) { if (e[0] === 'a' && names[no]) add(as, names[no], pair[1]); });
          });
        });
      }
    });
    function block(title, unit, list, games) {
      if (!list.length) return '';
      function rows(arr) {
        return arr.map(function (r) {
          var t = d.teams[r.team];
          return '<li class="lb-row' + (r.rank === 1 ? ' lb-top' : '') + '"><span class="lb-rank" aria-label="' + r.rank + '위">' + r.rank + '</span>' +
            KC.badge(t) + '<span class="lb-name">' + esc(r.name) + '<small>' + esc(t ? t.name : r.team) + '</small></span>' +
            '<b class="lb-n">' + r.n + unit + '</b></li>';
        }).join('');
      }
      // 동점자가 많으면 목록이 길어지므로 앞 LB_SHOW명만 먼저 보이고 나머지는 펼쳐 보게 한다
      var more = list.length > LB_SHOW + 2 ? list.slice(LB_SHOW) : [];
      var first = more.length ? list.slice(0, LB_SHOW) : list;
      return '<h3 class="lb-h">' + title + '</h3><ol class="lb-list">' + rows(first) + '</ol>' +
        (more.length ? '<details class="lb-more"><summary>나머지 ' + more.length + '명 더 보기</summary><ol class="lb-list">' + rows(more) + '</ol></details>' : '') +
        '<p class="lb-src">' + title.replace(' 순위', '') + ' 기록이 있는 ' + games + '경기 기준</p>';
    }
    var html = block('득점 순위', '골', denseTop(sc), gGames) + block('어시스트 순위', '개', denseTop(as), aGames);
    return html ? '<section class="lb" aria-label="리그 개인 순위">' + html +
      '<p class="data-note">같은 기록이면 같은 등수예요(1, 1, 2, 3…). 5등까지 모두 보여 줘요. 득점은 자책골 제외.</p></section>' : '';
  }

  function render() {
    var d = state.data;
    document.querySelectorAll('#st-comps .chip').forEach(function (b) {
      var on = b.dataset.comp === state.compId;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.getElementById('st-seasons').innerHTML = d.seasons.map(function (s) {
      var cur = s === d.comp.season;
      return '<button type="button" class="chip chip-sm' + (s === state.season ? ' active' : '') + '" data-season="' + esc(s) + '">' +
        esc(s) + (cur ? ' (이번 시즌)' : '') + '</button>';
    }).join('');

    var sm = d.all.filter(function (m) { return m.season === state.season; });
    var fin = sm.filter(function (m) { return m.status === 'finished' && m.score; });
    var body = document.getElementById('st-body');

    if (!fin.length) {
      body.innerHTML = '<div class="empty"><p><strong>아직 끝난 경기가 없어서 순위를 만들 수 없어요.</strong></p>' +
        '<p>경기 결과가 반영되면 여기에 순위가 나타나요.</p>' +
        '<button type="button" class="btn" id="st-go">일정 보러 가기</button></div>';
      document.getElementById('st-go').addEventListener('click', function () { KC.showView('schedule'); });
      return;
    }

    var rows = sortRows(compute(sm), d.teams);
    var favs = KC.favs.list();
    var last = fin[fin.length - 1];
    var maxP = rows.reduce(function (a, r) { return Math.max(a, r.p); }, 0);
    var minP = rows.reduce(function (a, r) { return Math.min(a, r.p); }, 1e9);
    var total = sm.length / 1; // 시즌 전체 경기 수
    var done = fin.length >= total;

    var list = rows.map(function (r, i) {
      var t = d.teams[r.id];
      var mine = favs.indexOf(KC.favs.key(d.comp.id, r.id)) >= 0;
      var gd = r.gf - r.ga;
      // 줄을 누르면 팀 상세(2026-27 유니폼)가 열린다 (js/team.js의 [data-kit-team] 처리)
      return '<li class="st-row clickable' + (mine ? ' mine' : '') + '" tabindex="0" role="button" data-kit-team="' + esc(d.comp.id + ':' + r.id) +
        '" aria-label="' + esc((t ? t.name : r.id) + ' 유니폼 보기') + '">' +
        '<span class="st-rank">' + (i + 1) + '</span>' +
        '<span class="st-team"><span class="st-name">' + KC.badge(t) + '<span>' + esc(t ? t.name : r.id) +
        (mine ? ' <span class="star" title="내 팀">★</span>' : '') + '</span></span>' + formHtml(r.form) + '</span>' +
        '<span class="st-num">' + r.p + '</span>' +
        '<span class="st-num st-pts">' + r.pts + '</span>' +
        '<span class="st-num">' + (gd > 0 ? '+' + gd : gd) + '</span>' +
        '<span class="st-num">' + r.gf + '</span></li>';
    }).join('');

    var hint = '<p class="st-hint">팀을 누르면 2026-27 유니폼을 볼 수 있어요.</p>';
    var note = done
      ?'<p class="data-note"><strong>' + esc(state.season) + ' 시즌 최종 순위</strong><br>끝난 ' + fin.length + '경기로 계산했어요.</p>'
      : '<p class="data-note"><strong>' + KC.parts(KC.dateKey(Date.parse(last.utc))).y + '년 ' +
        KC.longLabel(KC.dateKey(Date.parse(last.utc))) + '까지 반영 · 끝난 ' + fin.length + '경기</strong><br>' +
        (maxP !== minP ? '팀마다 치른 경기 수가 달라서(' + minP + '~' + maxP + '경기) 순위가 바뀔 수 있어요. ' : '') +
        '이후 결과는 아직 데이터에 없어요.</p>';

    body.innerHTML = hint +
      '<div class="st-head" aria-hidden="true"><span>순위</span><span>팀 · 최근 5경기</span><span>경기</span><span>승점</span><span>득실</span><span>득점</span></div>' +
      '<ol class="st-list">' + list + '</ol>' + note + leadersHtml(d, fin) +
      '<p class="data-note">정렬 기준: 승점 → 득실차 → 다득점 순이에요. 공식 순위와 같은지 보려면 위에서 지난 시즌을 골라 공식 최종 순위와 비교해 보세요.</p>';
  }

  if (shell()) select(KC.competitions()[0].id, null);
})();
