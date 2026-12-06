// 유니폼 일러스트 그리기: 색상 데이터(data/epl/kits.js)로 SVG를 만든다.
// 공식 이미지는 쓰지 않는다. 엠블럼과 스폰서 로고는 그리지 않는다. 외부 호출 없음.
// 사용: KC.kit.svg(kit, { side: 'front'|'back', name: 'SAKA', number: 7, label: '설명' }) -> SVG 문자열
(function () {
  'use strict';

  var KC = window.KC = window.KC || {};
  var uid = 0;

  // ---------- 색 계산 ----------
  function rgb(h) {
    h = String(h).replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function lum(h) {
    var c = rgb(h).map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    var la = lum(a), lb = lum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  // f<0이면 어둡게, f>0이면 밝게
  function shade(h, f) {
    var c = rgb(h).map(function (v) { return Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f); });
    return '#' + c.map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }

  // 글자 색: 바탕이 되는 색(몸통 색, 무늬가 있으면 무늬 색까지)에서 가장 잘 보이는 흰색/검은색
  function textColor(kit) {
    var bgs = [kit.body];
    if (kit.pattern && kit.pattern !== 'solid' && kit.patternColor) bgs.push(kit.patternColor);
    function worst(t) { return Math.min.apply(null, bgs.map(function (b) { return contrast(t, b); })); }
    return worst('#FFFFFF') >= worst('#000000') ? '#FFFFFF' : '#000000';
  }

  // 선수 이름 -> 유니폼에 쓰는 성(영문 대문자). 한 단어 이름은 그대로, van/de/di 같은 접두어는 성에 붙인다.
  var PARTICLES = ['van', 'von', 'de', 'del', 'della', 'di', 'da', 'dos', 'das', 'do', 'le', 'la', 'el', 'al', 'ter', 'ten', 'den', 'der', 'du', 'dos'];
  var SUFFIXES = ['jr', 'jr.', 'junior', 'ii', 'iii'];
  function surname(full) {
    var t = String(full || '').trim().split(/\s+/);
    if (t.length <= 1) return (t[0] || '').toUpperCase();
    var i = t.length - 1;
    if (SUFFIXES.indexOf(t[i].toLowerCase()) >= 0 && i > 1) i--;
    while (i > 1 && PARTICLES.indexOf(t[i - 1].toLowerCase()) >= 0) i--;
    return t.slice(i).join(' ').toUpperCase();
  }

  // ---------- 모양 (viewBox 폭 200) ----------
  var TORSO = function (back) {
    // 앞면은 둥글게 깊이 파인 목, 뒷면은 얕은 뒷목
    return 'M80 14 L46 28 L52 62 L50 168 L150 168 L148 62 L154 28 L120 14 Q100 ' + (back ? 21 : 37) + ' 80 14 Z';
  };
  var SLEEVE_L = 'M46 28 L10 64 L30 86 L52 62 Z';
  var SLEEVE_R = 'M154 28 L190 64 L170 86 L148 62 Z';
  var SHORTS = 'M56 176 L144 176 L152 228 L106 228 L100 208 L94 228 L48 228 Z';

  function patternSvg(kit, clipId) {
    var p = kit.pattern, c = kit.patternColor, s = '';
    if (!p || p === 'solid' || !c) return '';
    if (p === 'stripes') {
      for (var i = 0; i < 9; i += 2) s += '<rect x="' + (46 + i * 12) + '" y="10" width="12" height="162" fill="' + c + '"/>';
    } else if (p === 'hoops') {
      for (var j = 1; j < 11; j += 2) s += '<rect x="40" y="' + (14 + j * 14) + '" width="120" height="14" fill="' + c + '"/>';
    } else if (p === 'halves') {
      s = '<rect x="100" y="10" width="60" height="162" fill="' + c + '"/>';
    } else if (p === 'sash') {
      s = '<polygon points="46,10 86,10 160,172 118,172" fill="' + c + '"/>';
    }
    return '<g clip-path="url(#' + clipId + ')">' + s + '</g>';
  }

  // 뒷면 사진 위에 얹는 성·등번호 글자 (사진은 100x100 칸에 맞춰 놓고 그 위에 그린다).
  // 사진 색을 알 수 없을 때는 흰 글자 + 진한 외곽선으로 어떤 바탕에서도 읽히게 한다.
  // 사용자 결정(2026-12-04): 선수 마킹은 항상 흰색. 보내 주신 리버풀 뒷면 예시처럼
  // 위에는 굵은 이름(글자 간격 약간), 아래에는 아주 크고 굵은 번호. 연한 바탕에서도 보이도록 가는 그림자 선만 둔다.
  function overlay(o) {
    var edge = 'rgba(0,0,0,.35)';
    var base = 'text-anchor="middle" fill="#FFFFFF" stroke="' + edge + '" stroke-width=".5" stroke-linejoin="round" paint-order="stroke"';
    var s = '';
    if (o.name) {
      // 이름은 길이에 맞춰 줄이되 8.6을 넘지 않게 (예: VIRGIL 6글자 = 8.6)
      var size = Math.max(3.8, Math.min(8.6, 50 / (o.name.length * 0.95)));
      s += '<text x="50" y="34" font-size="' + size.toFixed(1) + '" letter-spacing="0.5" ' + base +
        ' font-family="Arial, Helvetica, sans-serif" font-weight="700">' + KC.esc(o.name) + '</text>';
    }
    if (o.number != null && o.number !== '') {
      var digits = String(o.number).length;
      s += '<text x="50" y="66" font-size="' + (digits > 1 ? 30 : 34) + '" ' + base +
        ' font-family="Arial Black, Impact, Arial, sans-serif" font-weight="900">' + KC.esc(String(o.number)) + '</text>';
    }
    return s;
  }

  KC.kit = {
    textColor: textColor,
    surname: surname,
    overlay: overlay,
    svg: function (kit, opts) {
      if (!kit || !kit.body) return '';
      opts = opts || {};
      var back = opts.side === 'back';
      var id = 'kit' + (++uid);
      var hasShorts = !!kit.shorts, hasSocks = !!kit.socks;
      var h = hasSocks ? 288 : hasShorts ? 234 : 176;
      var sleeves = kit.sleeves || kit.body;
      var line = 'stroke="rgba(0,0,0,.35)" stroke-width="1.5" stroke-linejoin="round"';
      // 목 둘레 선: 칼라 색 데이터가 없으면 몸통 색보다 살짝 어둡거나(어두운 색은 밝게) 한 이음선으로 그린다
      var trim = kit.collar || shade(kit.body, lum(kit.body) < 0.15 ? 0.4 : -0.3);
      var neck = 'M80 14 Q100 ' + (back ? 21 : 37) + ' 120 14';
      var s = '<svg class="kit-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 ' + h + '" role="img" aria-label="' +
        KC.esc(opts.label || (back ? '유니폼 뒷면' : '유니폼 앞면')) + '">' +
        '<defs><clipPath id="' + id + 'c"><path d="' + TORSO(back) + '"/></clipPath>' +
        '<linearGradient id="' + id + 'g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".14"/>' +
        '<stop offset="1" stop-color="#000" stop-opacity=".14"/></linearGradient></defs>';
      if (hasSocks) {
        s += '<rect x="58" y="236" width="30" height="46" rx="6" fill="' + kit.socks + '" ' + line + '/>' +
          '<rect x="112" y="236" width="30" height="46" rx="6" fill="' + kit.socks + '" ' + line + '/>';
      }
      if (hasShorts) s += '<path d="' + SHORTS + '" fill="' + kit.shorts + '" ' + line + '/>';
      s += '<path d="' + SLEEVE_L + '" fill="' + sleeves + '" ' + line + '/>' +
        '<path d="' + SLEEVE_R + '" fill="' + sleeves + '" ' + line + '/>' +
        '<path d="' + TORSO(back) + '" fill="' + kit.body + '"/>' +
        patternSvg(kit, id + 'c') +
        '<path d="' + TORSO(back) + '" fill="url(#' + id + 'g)"/>' +
        '<path d="' + TORSO(back) + '" fill="none" ' + line + '/>' +
        '<path d="M52 160 L148 160" stroke="rgba(0,0,0,.18)" stroke-width="1.5" fill="none"/>' +
        '<path d="' + neck + '" fill="none" stroke="' + trim + '" stroke-width="4" stroke-linecap="round"/>';
      // 앞면: 팀 마크(assets/crests 파일이 있는 팀만)와 가슴 스폰서 이름(글자, 정보가 있는 경우만)
      if (!back) {
        if (opts.crest) {
          s += '<image href="' + KC.esc(opts.crest) + '" x="108" y="38" width="26" height="26" preserveAspectRatio="xMidYMid meet"/>';
        }
        if (kit.sponsor) {
          var sc = textColor(kit);
          var sedge = sc === '#FFFFFF' ? 'rgba(0,0,0,.6)' : 'rgba(255,255,255,.7)';
          var sname = String(kit.sponsor);
          var ssize = Math.max(8, Math.min(13, 84 / (sname.length * 0.62)));
          s += '<text x="100" y="98" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="' +
            ssize.toFixed(1) + '" fill="' + sc + '" stroke="' + sedge + '" stroke-width=".5" paint-order="stroke">' + KC.esc(sname) + '</text>';
        }
      }
      // 뒷면: 고른 선수의 성과 등번호 (없으면 빈 뒷면)
      if (back && (opts.name || opts.number != null)) {
        // 사용자 결정(2026-12-04): 선수 마킹은 항상 흰색 (밝은 바탕에서도 보이게 진한 그림자 선을 둔다)
        var txt = 'text-anchor="middle" font-family="Arial Black, Arial, Helvetica, sans-serif" font-weight="900" fill="#FFFFFF"' +
          ' stroke="rgba(0,0,0,.6)" stroke-width="1.4" stroke-linejoin="round" paint-order="stroke"';
        if (opts.name) {
          var size = Math.max(8, Math.min(17, 92 / (opts.name.length * 0.72)));
          s += '<text x="100" y="62" font-size="' + size.toFixed(1) + '" ' + txt + '>' + KC.esc(opts.name) + '</text>';
        }
        if (opts.number != null && opts.number !== '') {
          s += '<text x="100" y="124" font-size="60" ' + txt + '>' + KC.esc(String(opts.number)) + '</text>';
        }
      }
      return s + '</svg>';
    }
  };
})();
