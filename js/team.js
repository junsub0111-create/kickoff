// 팀 상세 시트: 시즌 선택 칩 5개 + 홈/어웨이/서드 유니폼 카드(앞/뒤 뒤집기), 현재 시즌 뒷면에는 선수 고르기
// 들어가는 곳: 내 팀 탭의 "팀 유니폼" 목록, 경기 상세·선수 상세의 "유니폼 보기" 버튼 (data-kit-team="대회id:팀id")
// 데이터가 없는 팀·시즌은 "정보 없음"으로 보여준다. 외부 호출 없음.
(function () {
  'use strict';

  var KC = window.KC;
  var esc = KC.esc;
  var CURRENT = '2026-27';           // 사용자 결정(2026-11-27): 현재 시즌 유니폼만 다룬다
  // 사용자 결정(2026-12-04): 일단 서드는 화면에서 뺀다. 다시 쓰려면 third: '서드'를 추가한다(사진·데이터는 지우지 않았다).
  var KIND = { home: '홈', away: '어웨이' };
  var st = null;                     // 열려 있는 팀 상세의 상태

  function dataOf(compId) { return (window.DATA && window.DATA[compId]) || {}; }

  // 팀 마크 파일 경로 (data/crests.js). 파일이 없는 팀은 마크 없이 그린다
  function crestOf(teamId) { return (window.DATA && window.DATA.crests && window.DATA.crests[teamId]) || ''; }

  function kitOf(kind) {
    var k = dataOf(st.compId).kits;
    var t = k && k[st.teamId];
    var s = t && t[st.season];
    var kit = s && s[kind];
    return kit && kit.body ? kit : null;
  }

  function playerList() {
    return (dataOf(st.compId).players || []).filter(function (p) { return p.teamId === st.teamId; })
      .sort(function (a, b) {
        var an = a.no == null ? 999 : a.no, bn = b.no == null ? 999 : b.no;
        return an - bn || (a.name < b.name ? -1 : 1);
      });
  }
  function playerById(id) {
    return playerList().filter(function (p) { return p.id === id; })[0] || null;
  }

  // 사용자가 assets/kits/에 넣은 유니폼 사진 { front, back } (data/epl/kit_images.js). 없으면 null
  function imagesOf(kind) {
    var k = dataOf(st.compId).kitImages;
    var t = k && k[st.teamId];
    var s = t && t[st.season];
    return (s && s[kind]) || null;
  }

  // ---------- 그리기 ----------
  // 한 면: 사진이 있으면 사진, 없으면(앞면이 일러스트일 때만) 색상 일러스트, 그것도 없으면 안내
  function faceHtml(side, kit, img, label, player) {
    var src = img && img[side];
    var overlay = '';
    if (side === 'back' && player) {
      var nm = KC.kit.surname(player.name);
      overlay = KC.kit.overlay({ name: nm, number: player.no, kit: kit });
    }
    if (src) {
      if (overlay) {
        return '<svg class="kit-svg kit-photo" viewBox="0 0 100 100" role="img" aria-label="' + label + '">' +
          '<image href="' + esc(src) + '" x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid meet"/>' + overlay + '</svg>';
      }
      return '<img class="kit-photo" src="' + esc(src) + '" alt="' + label + '" loading="lazy">';
    }
    var frontIsPhoto = img && img.front;
    if (kit && !frontIsPhoto) {
      st.usedSvg = true;   // 일러스트가 한 장이라도 쓰이면 "색상 기반 일러스트" 안내를 보여준다
      var o = { side: side, label: label };
      if (side === 'front') o.crest = crestOf(st.teamId);
      if (side === 'back' && player) { o.name = KC.kit.surname(player.name); o.number = player.no; }
      return KC.kit.svg(kit, o);
    }
    return '<div class="kit-empty kit-noimg"><strong>' + (side === 'back' ? '뒷면' : '앞면') + ' 이미지가 없어요</strong></div>';
  }

  function cardHtml(kind) {
    var kit = kitOf(kind);
    var img = imagesOf(kind);
    var label = esc(st.team.name + ' ' + st.season + ' ' + KIND[kind] + ' 유니폼');
    if (!kit && !(img && (img.front || img.back))) {
      return '<div class="kit-card kit-none"><div class="kit-empty"><strong>정보 없음</strong>' +
        '<span>이 시즌 ' + KIND[kind] + ' 유니폼 정보를 구하지 못했어요.</span></div>' +
        '<div class="kit-name">' + KIND[kind] + '</div></div>';
    }
    var player = null;
    if (st.season === CURRENT && st.player) player = playerById(st.player);
    var isBack = st.sides[kind] === 'back';
    var pat = (kit && kit.pattern === null && !(img && img.front)) ? '<span class="kit-note">무늬 정보 없음 (단색으로 표시)</span>' : '';
    return '<div class="kit-card" data-kind="' + kind + '">' +
      '<div class="kit-stage"><div class="kit-flip' + (isBack ? ' is-back' : '') + '">' +
      '<div class="kit-face kit-front"' + (isBack ? ' aria-hidden="true"' : '') + '>' + faceHtml('front', kit, img, label + ' 앞면', null) + '</div>' +
      '<div class="kit-face kit-back"' + (isBack ? '' : ' aria-hidden="true"') + '>' + faceHtml('back', kit, img, label + ' 뒷면', player) + '</div>' +
      '</div></div>' +
      '<div class="kit-name">' + KIND[kind] + '</div>' + pat +
      '<button type="button" class="btn btn-ghost kit-flip-btn" data-kit-flip="' + kind + '">' +
      (isBack ? '앞면 보기' : '뒷면 보기') + '</button></div>';
  }

  function render() {
    var el = document.getElementById('kit-body');
    if (!el || !st) return;
    st.usedSvg = false;
    var kits = dataOf(st.compId).kits, imgs = dataOf(st.compId).kitImages;
    var has = (kits && kits[st.teamId]) || (imgs && imgs[st.teamId]);
    var html = '';
    if (!has) {
      html += '<div class="empty"><p><strong>이 팀의 유니폼 정보가 없어요.</strong></p><p>다른 팀을 골라 보세요.</p></div>';
    } else {
      var list = playerList();
      if (list.length) {
        html += '<div class="kit-pick"><label for="kit-player">뒷면에 넣을 선수</label>' +
          '<select id="kit-player"><option value="">선택 안 함 (이름·번호 없이)</option>' +
          list.map(function (p) {
            return '<option value="' + esc(p.id) + '"' + (p.id === st.player ? ' selected' : '') + '>' +
              (p.no != null ? p.no + '번 ' : '') + esc(p.ko || p.name) + '</option>';
          }).join('') + '</select></div>';
      }
      html += '<div class="kit-row" tabindex="0" aria-label="유니폼 목록 (옆으로 밀어서 보기)">' +
        Object.keys(KIND).map(cardHtml).join('') + '</div>';
    }
    el.innerHTML = html;
    var notes = document.querySelectorAll('.kit-svg-note');
    for (var i = 0; i < notes.length; i++) notes[i].hidden = !st.usedSvg;
  }

  // 경기 결과 시트에서 쓰는 한 팀의 유니폼 앞면 미리보기(홈/어웨이/서드). 정보가 없는 종류는 빼고, 하나도 없으면 안내만 보여준다
  KC.kitStrip = function (compId, teamId) {
    var d = dataOf(compId);
    var im = d.kitImages && d.kitImages[teamId] && d.kitImages[teamId][CURRENT];
    var kt = d.kits && d.kits[teamId] && d.kits[teamId][CURRENT];
    var out = '';
    Object.keys(KIND).forEach(function (kind) {
      var photo = im && im[kind] && im[kind].front;
      var kit = kt && kt[kind] && kt[kind].body ? kt[kind] : null;
      var inner = '';
      if (photo) inner = '<img class="kit-photo" src="' + esc(photo) + '" alt="' + esc(KIND[kind]) + ' 유니폼 앞면" loading="lazy">';
      else if (kit) inner = KC.kit.svg(kit, { side: 'front', label: KIND[kind] + ' 유니폼 앞면', crest: crestOf(teamId) });
      if (inner) out += '<div class="kit-thumb">' + inner + '<span>' + KIND[kind] + '</span></div>';
    });
    return out || '<p class="kit-hint">이 팀의 유니폼 정보가 없어요.</p>';
  };

  // ---------- 열기 ----------
  KC.openTeam = function (compId, teamId, trigger) {
    KC.loadComp(compId).then(function (d) {
      var team = d.teams[teamId];
      if (!team) return;
      st = { compId: compId, teamId: teamId, team: team, season: CURRENT, player: '', sides: {} };
      var venue = KC.venueText(compId, teamId);
      var mgr = team.manager ? '<p class="sheet-when">감독: ' + esc(team.manager) + '</p>' : '';
      KC.showSheet(
        '<div class="kit-head">' + KC.badge(team) + '<h2 class="sheet-title">' + esc(team.name) + '</h2></div>' + mgr +
        (venue ? '<p class="sheet-venue">홈구장: ' + esc(venue) + '</p>' : '') +
        '<h3 class="sheet-h">' + CURRENT + ' 시즌 유니폼</h3>' +
        '<div id="kit-body"></div>' +
        '<p class="disclaimer kit-svg-note">공식 이미지가 아닌 색상 기반 일러스트예요. 뒷면 디자인은 앞면과 같다고 가정했고 실제와 다를 수 있어요.</p>' +
        '<p class="disclaimer kit-svg-note">앞면의 팀 마크는 현재 마크이고, 스폰서는 이름을 글자로만 넣었어요(정보가 있는 팀만).</p>' +
        '<p class="disclaimer kit-credit">유니폼 색상 정보 출처: 위키백과·위키미디어 커먼즈 (CC BY-SA 4.0)</p>' +
        '<button type="button" class="btn sheet-close" data-close="1">닫기</button>', trigger, '팀 유니폼');
      render();
    }).catch(function () { /* 데이터를 못 읽으면 아무것도 열지 않는다 */ });
  };

  // ---------- 이벤트 ----------
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-kit-team]') : null;
    if (t) {
      var p = t.dataset.kitTeam.split(':');
      KC.openTeam(p[0], p[1], t);
      return;
    }
    if (!st) return;
    var f =e.target.closest('[data-kit-flip]');
    if (f) {
      var kind = f.dataset.kitFlip;
      var card = f.closest('.kit-card');
      var back = st.sides[kind] !== 'back';
      st.sides[kind] = back ? 'back' : 'front';
      card.querySelector('.kit-flip').classList.toggle('is-back', back);   // 클래스만 바꿔서 뒤집는 애니메이션이 보이게 한다
      card.querySelector('.kit-front').setAttribute('aria-hidden', back ? 'true' : 'false');
      card.querySelector('.kit-back').setAttribute('aria-hidden', back ? 'false' : 'true');
      f.textContent = back ? '앞면 보기' : '뒷면 보기';
    }
  });
  // 키보드: 순위표 줄처럼 버튼이 아닌 요소에 data-kit-team이 붙어 있어도 Enter·Space로 열린다
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var t = e.target.closest ? e.target.closest('[data-kit-team]') : null;
    if (t && t.tagName !== 'BUTTON') {
      e.preventDefault();
      var p = t.dataset.kitTeam.split(':');
      KC.openTeam(p[0], p[1], t);
    }
  });
  document.addEventListener('change', function (e) {
    if (st && e.target && e.target.id === 'kit-player') {
      st.player = e.target.value;
      render();
      var sel = document.getElementById('kit-player');
      if (sel) sel.focus();
    }
  });
})();
