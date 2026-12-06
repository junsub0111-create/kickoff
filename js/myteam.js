// 내 팀 탭: 응원 팀 고르기(여러 개, localStorage 저장), 다가오는 경기, 최근 결과
(function () {
  'use strict';

  var KC = window.KC;
  var esc = KC.esc;
  var root = document.getElementById('view-myteam');
  var loaded = {};          // 대회 id -> loadComp 결과
  var pickerOpen = null;    // null이면 '고른 팀이 없을 때만 펼침'

  function render() {
    var comps = KC.competitions();
    var favs = KC.favs.list();
    var hasFav = favs.length > 0;
    var open = pickerOpen === null ? !hasFav : pickerOpen;
    var html = '';

    if (!hasFav) {
      html += '<div class="empty intro"><p><strong>응원하는 팀을 골라 보세요</strong></p>' +
        '<p>여러 팀을 고를 수 있어요. 고른 팀의 다가오는 경기와 최근 결과를 여기에 모아 보여드려요.</p></div>';
    } else {
      html += '<div class="my-head"><h2 class="my-title">내 팀 ' + favs.length + '개</h2>' +
        '<button type="button" class="btn btn-ghost" id="toggle-picker" aria-expanded="' + open + '">' +
        (open ? '팀 목록 접기' : '팀 바꾸기') + '</button></div>';
    }

    if (open) html += pickerHtml(comps);

    if (hasFav) {
      var upcoming = [], recent = [];
      comps.forEach(function (c) {
        var d = loaded[c.id];
        if (!d) return;
        var now = Date.now();
        d.matches.forEach(function (m) {
          var mine = favs.indexOf(KC.favs.key(c.id, m.home)) >= 0 || favs.indexOf(KC.favs.key(c.id, m.away)) >= 0;
          if (!mine) return;
          if (m.status === 'finished') recent.push(m);
          else if (Date.parse(m.utc) >= now) upcoming.push(m);
        });
      });
      upcoming.sort(function (a, b) { return a.utc < b.utc ? -1 : 1; });
      recent.sort(function (a, b) { return a.utc < b.utc ? 1 : -1; });

      html += '<section class="my-sec"><h2 class="my-h">다가오는 경기</h2>' +
        (upcoming.length
          ? '<ul class="match-list">' + upcoming.slice(0, 5).map(function (m) { return KC.card(m, { date: true }); }).join('') + '</ul>'
          : '<div class="empty"><p>앞으로 예정된 내 팀 경기가 없어요.</p></div>') + '</section>';
      html += '<section class="my-sec"><h2 class="my-h">최근 결과</h2>' +
        (recent.length
          ? '<ul class="match-list">' + recent.slice(0, 5).map(function (m) { return KC.card(m, { date: true }); }).join('') + '</ul>'
          : '<div class="empty"><p>아직 반영된 내 팀 경기 결과가 없어요.</p></div>') + '</section>';
      html += '<p class="data-note disclaimer-note">' + KC.DISCLAIMER + '</p>';
    }

    html += kitLinksHtml(comps);
    root.innerHTML = html;
  }

  // 팀 유니폼 보기: 20팀 목록 (즐겨찾기와 상관없이 항상 보인다)
  function kitLinksHtml(comps) {
    var out = '';
    comps.forEach(function (c) {
      var d = loaded[c.id];
      if (!d) return;
      var list = Object.keys(d.teams).map(function (k) { return d.teams[k]; })
        .filter(function (t) { return t.current; })
        .sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
      out += '<section class="my-sec"><h2 class="my-h">팀 유니폼 보기</h2>' +
        '<p class="picker-comp">팀을 누르면 최근 5시즌 홈·어웨이·서드 유니폼을 앞뒤로 볼 수 있어요.</p>' +
        '<ul class="team-grid">' + list.map(function (t) {
          return '<li><button type="button" class="team-pick" data-kit-team="' + esc(c.id + ':' + t.id) + '">' +
            KC.badge(t) + '<span class="tp-name">' + esc(t.name) + '</span></button></li>';
        }).join('') + '</ul></section>';
    });
    return out;
  }

  function pickerHtml(comps) {
    var out = '<section class="picker" aria-label="응원 팀 고르기">';
    comps.forEach(function (c) {
      var d = loaded[c.id];
      if (!d) { out += '<div class="empty"><p>팀 목록을 불러오는 중이에요…</p></div>'; return; }
      var list = Object.keys(d.teams).map(function (k) { return d.teams[k]; })
        .filter(function (t) { return t.current; })
        .sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
      out += (comps.length > 1 ? '<h3 class="picker-comp">' + esc(c.name) + '</h3>' : '') +
        '<ul class="team-grid">' + list.map(function (t) {
          var key = KC.favs.key(c.id, t.id);
          var on = KC.favs.has(key);
          return '<li><button type="button" class="team-pick' + (on ? ' on' : '') + '" data-fav="' + esc(key) +
            '" aria-pressed="' + on + '">' + KC.badge(t) + '<span class="tp-name">' + esc(t.name) + '</span>' +
            '<span class="tp-mark" aria-hidden="true">' + (on ? '✓' : '') + '</span></button></li>';
        }).join('') + '</ul>';
    });
    return out + '</section>';
  }

  root.addEventListener('click', function (e) {
    var b = e.target.closest('[data-fav]');
    if (b) {
      var scroll = window.scrollY;
      KC.favs.toggle(b.dataset.fav);   // onChange에서 화면을 다시 그린다
      window.scrollTo(0, scroll);
      var again = root.querySelector('[data-fav="' + b.dataset.fav.replace(/"/g, '') + '"]');
      if (again) again.focus({ preventScroll: true });
      return;
    }
    if (e.target.closest('#toggle-picker')) {
      var open = pickerOpen === null ? KC.favs.list().length === 0 : pickerOpen;
      pickerOpen = !open;
      render();
    }
  });

  KC.favs.onChange(function () {
    // 처음 팀을 고르는 중에는 목록을 계속 펼쳐 둔다. 다 고른 뒤 접으려면 '팀 목록 접기'를 누른다.
    if (pickerOpen === null && KC.favs.list().length > 0) pickerOpen = true;
    if (KC.favs.list().length === 0) pickerOpen = null;
    render();
  });

  render();
  Promise.all(KC.competitions().map(function (c) {
    return KC.loadComp(c.id).then(function (d) { loaded[c.id] = d; });
  })).then(render).catch(function () {
    root.innerHTML = '<div class="empty"><p>데이터 파일을 불러오지 못했어요.</p></div>';
  });
})();
