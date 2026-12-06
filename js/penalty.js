// 게임 탭: 승부차기 (js/game.js의 설정 화면에서 시작한다)
// - 실제 승부차기 규칙: 5번씩 번갈아 차고, 도중에 상대가 따라잡을 수 없으면 바로 끝, 5번 뒤 같으면 한 번씩 차는 서든데스.
//   키커는 1번~11번 순서(모두 한 번씩 찬 뒤에 다시 1번부터). 먼저 차는 팀은 동전 던지기(무작위).
// - 차는 차례: 조이스틱(방향키)으로 조준 → 게이지가 초록(알맞은 힘)일 때 슛 버튼(D). 너무 약하거나 세면 빗나가거나 막히기 쉽다.
// - 막는 차례: 방향키로 막을 방향을 정하고 다이빙 버튼(D). 키커가 차기 전에 눌러 두어도 되지만 늦게 누를수록 불리하다.
// - 선수 능력치는 쓰지 않는다 (실제 선수 능력과 무관한 게임 설정). 외부 호출 없음. canvas 2D 도트 그래픽.
(function () {
  'use strict';
  var KC = window.KC, G = KC && KC._gm;
  if (!KC || !G) return;
  var clamp = G.clamp, rnd = G.rnd;

  var BW = 100;                  // 도트 버퍼 가로
  var GW = 76, GH = 24;          // 골대 가로·세로 (버퍼 픽셀)
  var RUN = 0.45, FLY = 0.6, RES = 1.7;
  var p = null, els = null;

  // ---------- 규칙 ----------
  function kicksOf(t) { return p.shots[t].length; }
  function goalsOf(t) { return p.shots[t].filter(function (s) { return s === 'G'; }).length; }
  function other(t) { return t === 'me' ? 'opp' : 'me'; }

  function winner() {                       // 끝났으면 'me' / 'opp', 아니면 null
    var a = p.first, b = other(p.first);
    var ka = kicksOf(a), kb = kicksOf(b), ga = goalsOf(a), gb = goalsOf(b);
    if (ka <= 5 && kb <= 5) {               // 정규 5번 안에서는 남은 기회로도 못 따라잡으면 끝
      var ra = 5 - ka, rb = 5 - kb;
      if (ga > gb + rb) return a;
      if (gb > ga + ra) return b;
    }
    if (ka === kb && ka >= 5 && ga !== gb) return ga > gb ? a : b;      // 서든데스: 같은 횟수를 찼는데 차이가 나면 끝
    return null;
  }

  // ---------- 시작 ----------
  function start(o) {
    var keeperOf = function (list) { for (var i = 0; i < list.length; i++) if (list[i].pos === 'GK') return list[i]; return list[list.length - 1]; };
    p = { o: o, order: { me: o.me, opp: o.opp }, keeper: { me: keeperOf(o.me), opp: keeperOf(o.opp) },
      first: rnd() < 0.5 ? 'me' : 'opp', shots: { me: [], opp: [] }, idx: { me: 0, opp: 0 }, turn: null, phase: 'toss', t: 2.0, time: 0,
      cur: { x: 0, y: 0.45 }, joy: { x: 0, y: 0 }, kb: { l: 0, r: 0, u: 0, d: 0 }, pre: null, dive: null, shot: null, ft: 0, res: null,
      over: false, dead: false, raf: 0, last: 0, hud: {}, BH: 150, S: 3, diff: o.diff };
    buildDom();
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    updateBoard();
    p.last = performance.now();
    p.raf = requestAnimationFrame(frame);
  }

  function kicker() { return p.order[p.turn][p.idx[p.turn] % 11]; }
  function keeper() { return p.keeper[other(p.turn)]; }

  function beginKick() {
    p.turn = p.turn ? other(p.turn) : p.first;
    p.phase = 'aim'; p.cur = { x: 0, y: 0.45 }; p.pre = null; p.dive = null; p.shot = null; p.ft = 0; p.res = null; p.t = 0;
    p.aimT = 0; p.gph = 0; p.zone = 0; p.cur = { x: 0, y: 0.5 }; p.tgt = null; p.wait = 1.5 + rnd() * 0.6;
    updateBoard();
  }

  // ---------- 입력 ----------
  function dirNow() {
    var x = p.joy.x, y = p.joy.y;
    if (Math.abs(x) + Math.abs(y) < 0.12) { x = p.kb.r - p.kb.l; y = p.kb.d - p.kb.u; }
    return { x: x, y: y };
  }
  // 고를 수 있는 5곳: 중앙, 왼쪽 위·아래, 오른쪽 위·아래
  var ZONES = [
    { x: 0, y: 0.5, dx: 0, dy: 'mid', name: '중앙' },
    { x: -0.78, y: 0.8, dx: -1, dy: 'high', name: '왼쪽 위' },
    { x: -0.78, y: 0.2, dx: -1, dy: 'low', name: '왼쪽 아래' },
    { x: 0.78, y: 0.8, dx: 1, dy: 'high', name: '오른쪽 위' },
    { x: 0.78, y: 0.2, dx: 1, dy: 'low', name: '오른쪽 아래' }
  ];
  function zoneFrom(d, prev) {        // 조이스틱을 놓으면 직전 선택 유지, 좌우로 밀면 왼쪽/오른쪽(위·아래는 상하), 위아래만 밀면 중앙
    if (Math.abs(d.x) + Math.abs(d.y) < 0.25) return prev;
    if (Math.abs(d.x) < 0.3) return 0;
    var hi = d.y < -0.15;
    return d.x < 0 ? (hi ? 1 : 2) : (hi ? 3 : 4);
  }
  // 조준점은 5곳에 딱 붙지 않고 조이스틱 방향으로 부드럽게 따라간다 (놓으면 그 자리에 멈춤)
  function moveCur(dt) {
    var d = dirNow();
    if (Math.abs(d.x) + Math.abs(d.y) >= 0.2) p.tgt = { x: clamp(d.x * 1.0, -0.92, 0.92), y: clamp(0.5 - d.y * 0.45, 0.08, 0.92) };
    if (p.tgt) { var k = Math.min(1, dt * 6); p.cur.x += (p.tgt.x - p.cur.x) * k; p.cur.y += (p.tgt.y - p.cur.y) * k; }
    p.zone = zoneNear(p.cur);
  }
  function zoneNear(c) {              // 다이빙 방향은 조준점에서 가장 가까운 칸
    if (Math.abs(c.x) < 0.33) return 0;
    var hi = c.y > 0.5;
    return c.x < 0 ? (hi ? 1 : 2) : (hi ? 3 : 4);
  }
  function action() {
    if (!p || p.over || p.phase === 'toss' || p.phase === 'res') return;
    if (p.turn === 'me') { if (p.phase === 'aim') lockShot(); return; }
    // 막는 차례: 방향을 읽어 다이빙 (키커가 차기 전에 눌러 두면 차는 순간 뛴다)
    if (p.dive || p.pre) return;
    var zn = ZONES[p.zone], dx = zn.dx, dy = zn.dy;
    if (p.phase === 'fly') p.dive = { dx: dx, dy: dy, t0: p.ft, late: p.ft };
    else p.pre = { dx: dx, dy: dy };
  }
  function onKeyDown(e) {
    if (!p) return;
    var k = e.key, hit = true;
    if (k === 'ArrowLeft') p.kb.l = 1; else if (k === 'ArrowRight') p.kb.r = 1; else if (k === 'ArrowUp') p.kb.u = 1; else if (k === 'ArrowDown') p.kb.d = 1;
    else if (k === 'd' || k === 'D' || k === 'ㅇ' || k === ' ' || k === 'Enter') { if (!e.repeat) action(); }
    else hit = false;
    if (hit) e.preventDefault();
  }
  function onKeyUp(e) {
    if (!p) return;
    var k = e.key;
    if (k === 'ArrowLeft') p.kb.l = 0; else if (k === 'ArrowRight') p.kb.r = 0; else if (k === 'ArrowUp') p.kb.u = 0; else if (k === 'ArrowDown') p.kb.d = 0;
  }

  // ---------- 슛 판정 ----------
  function gauge() { var q = (p.gph || 0) % 2; return q < 1 ? q : 2 - q; }       // 0→1→0 반복 (오래 끌수록 빨라짐)

  function lockShot() {               // 사용자가 차는 순간: 게이지 값으로 정확도가 정해진다 (초록 구간 0.64~0.80)
    var g = gauge(), e = clamp((Math.abs(g - 0.72) - 0.08) / 0.45, 0, 1);
    var x = p.cur.x + (rnd() * 2 - 1) * (0.04 + e * 0.6);
    var y = p.cur.y + (rnd() * 2 - 1) * (0.04 + e * 0.4) + (g > 0.93 ? 0.35 : 0);
    p.shot = { x: x, y: y, weak: g < 0.3, power: g };
    var f = p.diff.acc / 0.72, r = rnd();                                                      // 상대 골키퍼의 다이빙 선택
    p.aiDive = { dx: r < 0.42 ? -1 : r < 0.58 ? 0 : 1, dy: ['low', 'mid', 'high'][rnd() < 0.4 ? 0 : rnd() < 0.33 ? 1 : 2], f: f };
    p.phase = 'run'; p.t = RUN;
  }

  function aiKick() {                 // 상대가 차는 차례: 구석 위주로 무작위 조준
    var r = rnd(), zi = r < 0.2 ? 0 : r < 0.42 ? 2 : r < 0.64 ? 4 : r < 0.82 ? 1 : 3, zz = ZONES[zi];
    var x = zz.x + (rnd() * 2 - 1) * 0.14, y = zz.y + (rnd() * 2 - 1) * 0.1;
    if (rnd() < (1 - p.diff.acc) * 0.3) { if (rnd() < 0.5) x = (x < 0 ? -1 : 1) * 1.12; else y = 1.15; }   // 난이도가 낮으면 가끔 빗나감
    p.shot = { x: x, y: y, weak: false, power: 0.75 };
    p.phase = 'run'; p.t = RUN;
  }

  function judge() {                  // 결과: goal / save / wide / over / post
    var s = p.shot, d = p.dive;
    if (Math.abs(s.x) > 1.02) return 'wide';
    if (s.y > 1.02) return 'over';
    if ((Math.abs(s.x) > 0.95 || s.y > 0.95) && rnd() < 0.5) return 'post';
    var dx, dy, f = 1, late = 0, noDive = false;
    if (p.turn === 'me') { dx = p.aiDive.dx; dy = p.aiDive.dy; f = p.aiDive.f; late = 0.05; }
    else if (d) { dx = d.dx; dy = d.dy; late = d.late || 0; }
    else noDive = true;
    if (noDive) return (Math.abs(s.x) < 0.22 && s.y < 0.65 && rnd() < 0.6) ? 'save' : 'goal';       // 안 뛰면 정면 공만 막힌다
    var half = (dx === 0 ? 0.30 : 0.40) * f * (1 - 0.9 * clamp(late, 0, 1));
    if (Math.abs(s.x - dx * 0.62) > half) return 'goal';
    if (dy === 'high' && s.y < 0.4) return 'goal';
    if (dy === 'low' && s.y > 0.6) return 'goal';
    if (dy === 'mid' && (s.y < 0.2 || s.y > 0.8)) return 'goal';
    var corner = clamp((Math.abs(s.x) - 0.6) / 0.4, 0, 1) * clamp((Math.abs(s.y - 0.5) - 0.15) / 0.35, 0, 1);
    var ps = 0.88 - corner * 0.55 + (s.weak ? 0.25 : 0);
    return rnd() < ps ? 'save' : 'goal';
  }

  function resolve() {
    var kind = judge(), t = p.turn;
    p.res = { kind: kind };
    p.shots[t].push(kind === 'goal' ? 'G' : 'X');
    p.phase = 'res'; p.t = RES;
    updateBoard();
  }

  function afterKick() {
    p.idx[p.turn]++;
    var w = winner();
    if (w) { finish(w); return; }
    beginKick();
  }

  // ---------- 갱신 ----------
  function update(dt) {
    p.time += dt;
    if (p.phase === 'toss') { p.t -= dt; if (p.t <= 0) beginKick(); return; }
    if (p.phase === 'aim') {
      p.aimT += dt;
      if (p.turn === 'me') {
        moveCur(dt);
        p.gph += dt * 0.87 * Math.min(4, 1 + 0.22 * p.aimT);       // 시간이 갈수록 게이지가 빨라진다 (최대 4배)
      } else { moveCur(dt); p.wait -= dt; if (p.wait <= 0) aiKick(); }
    } else if (p.phase === 'run') {
      if (p.turn === 'opp' && !p.pre) moveCur(dt);
      p.t -= dt;
      if (p.t <= 0) {
        p.phase = 'fly'; p.ft = 0;
        if (p.turn === 'me') p.dive = { dx: p.aiDive.dx, dy: p.aiDive.dy, t0: 0.08, late: 0.05 };
        else if (p.pre) p.dive = { dx: p.pre.dx, dy: p.pre.dy, t0: 0, late: 0 };
      }
    } else if (p.phase === 'fly') {
      p.ft += dt / FLY;
      if (p.ft >= 1) { p.ft = 1; resolve(); }
    } else if (p.phase === 'res') {
      p.t -= dt;
      if (p.t <= 0) afterKick();
    }
  }

  // ---------- 그리기 ----------
  function resize() {
    if (!p || !els) return;
    var box = els.stage.getBoundingClientRect(), cw = Math.floor(box.width), ch = Math.floor(box.height);
    if (!(cw > 0 && ch > 0)) return;
    p.S = cw / BW; p.BH = Math.max(110, Math.ceil(ch / p.S));
    els.canvas.width = cw; els.canvas.height = ch;
    els.canvas.style.width = cw + 'px'; els.canvas.style.height = ch + 'px';
    els.low.width = BW; els.low.height = p.BH;
  }

  function gx() { return Math.round((BW - GW) / 2); }
  function gy() { return Math.round(p.BH * 0.2); }
  function spotY() { return Math.round(p.BH * 0.7); }
  function toX(x) { return gx() + GW / 2 + x * GW / 2; }
  function toY(y) { return gy() + GH - y * GH; }

  function kitOf(team, pl, isKeeper) { var k = p.o.kits; return team === 'me' ? (isKeeper || pl.pos === 'GK' ? k.gkMe : k.me) : (isKeeper || pl.pos === 'GK' ? k.gkOpp : k.opp); }
  function hairOf(pl) { return ['#2b1d12', '#6b4423', '#c9a24b', '#111111'][(pl.no != null ? pl.no : 0) % 4]; }

  function drawSprite(ctx, key, kit, pl, cx, feetY, scale, rot) {
    var spr = G.sprite(key, kit.jersey, kit.shorts, kit.socks, hairOf(pl)), w = 9 * scale, h = 12 * scale;
    ctx.save(); ctx.translate(Math.round(cx), Math.round(feetY - h / 2));
    if (rot) ctx.rotate(rot);
    ctx.drawImage(spr, Math.round(-w / 2), Math.round(-h / 2), Math.round(w), Math.round(h));
    ctx.restore();
  }

  function drawScene(ctx) {
    var BH = p.BH, x0 = gx(), y0 = gy(), gl = y0 + GH;
    ctx.fillStyle = '#1c5a30'; ctx.fillRect(0, 0, BW, BH);
    for (var yy = 0; yy < BH; yy += 14) { ctx.fillStyle = (yy / 14) % 2 ? '#2d8a4a' : '#339651'; ctx.fillRect(0, yy, BW, 14); }
    ctx.fillStyle = '#0d2b1c'; ctx.fillRect(0, 0, BW, y0 - 4);                                    // 골대 뒤 관중석 느낌의 어두운 띠
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, gl, BW, 1);                                                                    // 골라인
    ctx.fillRect(22, gl, 1, 12); ctx.fillRect(77, gl, 1, 12); ctx.fillRect(22, gl + 12, 56, 1);    // 골 에어리어
    ctx.fillRect(3, gl, 1, spotY() + 14 - gl); ctx.fillRect(96, gl, 1, spotY() + 14 - gl); ctx.fillRect(3, spotY() + 14, 94, 1);   // 페널티 에어리어
    ctx.fillRect(49, spotY(), 2, 2);                                                               // 페널티 지점
    ctx.fillStyle = '#16372a'; ctx.fillRect(x0, y0, GW, GH);                                       // 그물
    ctx.fillStyle = '#3d6a52';
    for (var nx = 0; nx <= GW; nx += 4) ctx.fillRect(x0 + nx, y0, 1, GH);
    for (var ny = 0; ny <= GH; ny += 4) ctx.fillRect(x0, y0 + ny, GW, 1);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x0 - 1, y0 - 1, 2, GH + 2); ctx.fillRect(x0 + GW - 1, y0 - 1, 2, GH + 2); ctx.fillRect(x0 - 1, y0 - 1, GW + 2, 2);   // 골대

    // 골키퍼
    var kp = keeper(), kteam = other(p.turn || p.first), kk = kitOf(kteam, kp, true), kx = 50, ky = gl - 1, rot = 0, d = 0;
    if (p.dive) { d = clamp((p.ft - p.dive.t0) / 0.45, 0, 1); if (p.phase === 'res') d = 1; }
    else if (p.phase === 'res' && p.res && p.turn === 'me' && p.aiDive) d = 1;
    var dv = p.dive; if (!dv && p.phase === 'res' && p.turn === 'me' && p.aiDive) dv = p.aiDive;
    if (dv && d > 0) { kx = 50 + dv.dx * 24 * d; ky = gl - 1 - (dv.dy === 'high' ? 9 : dv.dy === 'mid' ? 3 : 0) * d; rot = dv.dx * 1.15 * d; }
    drawSprite(ctx, 'downA', kk, kp, kx, ky, 1.7, rot);

    // 공과 키커
    var kc = p.turn ? kicker() : null, runT = p.phase === 'run' ? 1 - p.t / RUN : (p.phase === 'fly' || p.phase === 'res' ? 1 : 0);
    var bx = 50, by = spotY(), bs = 4, lift = 0;
    if (p.phase === 'fly' || p.phase === 'res') {
      var t = p.phase === 'res' ? 1 : p.ft, sx = toX(clamp(p.shot.x, -1.3, 1.3)), sy = toY(clamp(p.shot.y, -0.1, 1.3));
      if (p.res && p.res.kind === 'save') { sx = clamp(sx, 20, 80); }
      bx = 50 + (sx - 50) * t; by = spotY() + (sy - spotY()) * t; lift = Math.sin(Math.PI * t) * 7; bs = t < 0.5 ? 4 : 3;
    }
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(Math.round(bx) - 1, Math.round(by) + 1, 3, 1);
    if (kc) drawSprite(ctx, Math.floor(p.time * 9) % 2 && p.phase === 'run' ? 'upB' : 'upA', kitOf(p.turn, kc, false), kc, 50, spotY() + 22 - runT * 12, 1.5, 0);
    var bY = Math.round(by - lift);
    ctx.fillStyle = '#171717'; ctx.fillRect(Math.round(bx) - Math.floor(bs / 2) - 1, bY - Math.floor(bs / 2) - 1, bs + 2, bs + 2);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(bx) - Math.floor(bs / 2), bY - Math.floor(bs / 2), bs, bs);

    // 조준점 (내가 찰 때) / 막을 방향 미리보기 (내가 막을 때)
    var pickMe = p.phase === 'aim' && p.turn === 'me', pickKeep = p.turn === 'opp' && (p.phase === 'aim' || p.phase === 'run') && !p.pre;
    if (pickMe || pickKeep) {
      for (var zi = 0; zi < ZONES.length; zi++) {                 // 5곳 표시, 고른 곳은 노란 십자 + 큰 칸
        var zc = ZONES[zi], zx2 = Math.round(toX(zc.x)), zy2 = Math.round(toY(zc.y));
        ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(zx2 - 1, zy2 - 1, 3, 3);       // 5곳은 흐린 길잡이 점
      }
      var cx = Math.round(toX(p.cur.x)), cy = Math.round(toY(p.cur.y));                        // 조준점은 부드럽게 움직임
      ctx.fillStyle = '#111111'; ctx.fillRect(cx - 8, cy - 2, 16, 4); ctx.fillRect(cx - 2, cy - 8, 4, 16);
      ctx.fillStyle = '#ffe27a'; ctx.fillRect(cx - 7, cy - 1, 5, 2); ctx.fillRect(cx + 3, cy - 1, 5, 2); ctx.fillRect(cx - 1, cy - 7, 2, 5); ctx.fillRect(cx - 1, cy + 3, 2, 5);
    }
  }

  var RES_TEXT = { goal: '골!', save: '선방!', wide: '빗나갔어요', over: '골대 위로!', post: '골대를 맞았어요' };

  function draw() {
    if (!els || !p.S) return;
    var lctx = els.lctx, ctx = els.ctx;
    lctx.imageSmoothingEnabled = false;
    drawScene(lctx);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(els.low, 0, 0, BW, p.BH, 0, 0, els.canvas.width, els.canvas.height);
    var W = els.canvas.width, H = els.canvas.height;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // 게이지 (내가 찰 때)
    if (p.phase === 'aim' && p.turn === 'me') {
      var bw = W * 0.7, bx0 = (W - bw) / 2, by0 = H - 40;
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(bx0 - 4, by0 - 4, bw + 8, 28);
      ctx.fillStyle = '#7a2a2a'; ctx.fillRect(bx0, by0, bw, 20);
      ctx.fillStyle = '#2fbf71'; ctx.fillRect(bx0 + bw * 0.64, by0, bw * 0.16, 20);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(bx0 + bw * gauge() - 3, by0 - 4, 6, 28);
    }
    var toast = '';
    if (p.phase === 'toss') toast = '동전 던지기! ' + (p.first === 'me' ? '우리 팀' : '상대 팀') + '이 먼저 차요';
    else if (p.phase === 'res' && p.res) toast = RES_TEXT[p.res.kind];
    if (toast) {
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, H * 0.45, W, 70);
      ctx.fillStyle = p.res && p.res.kind === 'goal' ? '#7ee07a' : '#ffffff'; ctx.font = 'bold 30px Arial, sans-serif';
      ctx.fillText(toast, W / 2, H * 0.45 + 36);
    }
  }

  // ---------- 화면 요소 ----------
  function buildDom() {
    var div = document.createElement('div');
    div.className = 'gm-play'; div.id = 'pen-play';
    div.innerHTML =
      '<div class="gm-hud"><button type="button" class="gm-exit" id="pen-exit">나가기</button><div class="gm-score" id="pen-score"></div></div>' +
      '<div class="pen-board" id="pen-board"></div><div class="gm-who" id="pen-who"></div>' +
      '<div class="gm-stage" id="pen-stage"><canvas id="pen-canvas" aria-label="승부차기"></canvas></div>' +
      '<div class="gm-keys">PC: 방향키 조준·방향 선택 · D(또는 스페이스) 슛/다이빙</div>' +
      '<div class="gm-controls"><div class="gm-joy" id="pen-joy" aria-label="조준 조이스틱"><div class="gm-knob" id="pen-knob"></div></div>' +
      '<div class="gm-btns"><button type="button" class="gm-act shoot" id="pen-act">슛</button></div></div>';
    document.body.appendChild(div);
    document.body.classList.add('gm-playing');
    document.body.classList.toggle('gm-pc', G.isPc());
    els = { play: div, canvas: div.querySelector('#pen-canvas'), stage: div.querySelector('#pen-stage'), score: div.querySelector('#pen-score'), board: div.querySelector('#pen-board'),
      who: div.querySelector('#pen-who'), joy: div.querySelector('#pen-joy'), knob: div.querySelector('#pen-knob'), act: div.querySelector('#pen-act') };
    els.ctx = els.canvas.getContext('2d');
    els.low = document.createElement('canvas'); els.lctx = els.low.getContext('2d');
    if (window.ResizeObserver) { els.ro = new ResizeObserver(resize); els.ro.observe(els.stage); }

    var R = 46, pid = null;
    function joyMove(ev) {
      var r = els.joy.getBoundingClientRect(), dx = ev.clientX - (r.left + r.width / 2), dy = ev.clientY - (r.top + r.height / 2);
      var l = Math.sqrt(dx * dx + dy * dy), k = l > R ? R / l : 1; dx *= k; dy *= k;
      els.knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; p.joy.x = dx / R; p.joy.y = dy / R;
    }
    function joyEnd() { pid = null; p.joy.x = 0; p.joy.y = 0; els.knob.style.transform = ''; }
    els.joy.addEventListener('pointerdown', function (ev) { pid = ev.pointerId; try { els.joy.setPointerCapture(pid); } catch (e) { /* 무시 */ } joyMove(ev); ev.preventDefault(); });
    els.joy.addEventListener('pointermove', function (ev) { if (ev.pointerId === pid) joyMove(ev); });
    els.joy.addEventListener('pointerup', joyEnd); els.joy.addEventListener('pointercancel', joyEnd);
    els.act.addEventListener('pointerdown', function (ev) { ev.preventDefault(); action(); });
    div.querySelector('#pen-exit').addEventListener('click', function () {
      if (!p.over && !window.confirm('승부차기를 그만두고 나갈까요? (기록은 저장되지 않아요)')) return;
      exit(false);
    });
  }

  function circles(t) {
    var n = Math.max(5, p.shots[t].length + (p.turn === t && p.phase !== 'toss' && p.phase !== 'res' ? 1 : 0)), h = '';
    for (var i = 0; i < n; i++) {
      var s = p.shots[t][i];
      h += '<span class="pen-dot ' + (s === 'G' ? 'g' : s === 'X' ? 'x' : (i === p.shots[t].length && p.turn === t ? 'now' : '')) + '">' + (s === 'G' ? '⚽' : s === 'X' ? '✕' : i + 1) + '</span>';
    }
    return h;
  }
  function updateBoard() {
    var o = p.o, nm = function (t) { var tm = t === 'me' ? o.myTeam : o.oppTeam; return tm ? tm.short || tm.name : (t === 'me' ? '우리' : '상대'); };
    els.board.innerHTML = ['me', 'opp'].map(function (t) {
      return '<div class="pen-row"><strong>' + nm(t) + '</strong><span class="pen-dots">' + circles(t) + '</span><b>' + goalsOf(t) + '</b></div>';
    }).join('');
    els.score.textContent = nm('me') + ' ' + goalsOf('me') + ' : ' + goalsOf('opp') + ' ' + nm('opp');
  }

  function hud() {
    var w, btn, dis = false;
    if (p.phase === 'toss') { w = '승부차기를 시작해요'; btn = '슛'; dis = true; }
    else if (p.turn === 'me') {
      var k = kicker(); w = '우리 ' + (p.idx.me % 11 + 1) + '번 키커 ' + G.pname(k) + ': 5곳 중 [' + ZONES[p.zone].name + '] 선택, 게이지가 초록일 때 슛! (오래 끌면 빨라져요)'; btn = '슛'; dis = p.phase !== 'aim';
    } else {
      var k2 = kicker(); w = '상대 ' + (p.idx.opp % 11 + 1) + '번 키커 ' + G.pname(k2) + ': 5곳 중 [' + ZONES[p.zone].name + '] 선택하고 다이빙!'; btn = '다이빙'; dis = p.phase === 'res' || !!p.pre || !!p.dive;
    }
    if (p.hud.w !== w) { p.hud.w = w; els.who.textContent = w; }
    if (p.hud.b !== btn) { p.hud.b = btn; els.act.textContent = btn; }
    if (p.hud.d !== dis) { p.hud.d = dis; els.act.style.opacity = dis ? 0.5 : 1; }
  }

  function frame(ts) {
    if (!p || p.dead) return;
    var dt = Math.min(0.05, (ts - p.last) / 1000 || 0.016); p.last = ts;
    if (!p.over) update(dt);
    draw(); hud();
    if (!p.dead) p.raf = requestAnimationFrame(frame);
  }

  // ---------- 끝 ----------
  function finish(w) {
    p.over = true;
    var win = w === 'me', a = goalsOf('me'), b = goalsOf('opp');
    p.o.record(win);
    var res = document.createElement('div');
    res.className = 'gm-result';
    res.innerHTML = '<div class="gm-result-card"><h2>' + (win ? '승부차기 승리! 🎉' : '승부차기 패배') + '</h2><div class="gm-big">' + a + ' : ' + b + '</div>' +
      '<ul class="gm-stats"><li><span>우리 팀 킥</span><strong>' + p.shots.me.map(function (s) { return s === 'G' ? '⚽' : '✕'; }).join(' ') + '</strong></li>' +
      '<li><span>상대 팀 킥</span><strong>' + p.shots.opp.map(function (s) { return s === 'G' ? '⚽' : '✕'; }).join(' ') + '</strong></li>' +
      '<li><span>난이도</span><strong>' + p.diff.name + '</strong></li></ul>' +
      '<button type="button" class="btn" id="pen-again">다시 하기</button><button type="button" class="btn btn-ghost" id="pen-other">다른 경기 고르기</button></div>';
    els.play.appendChild(res);
    res.querySelector('#pen-again').addEventListener('click', function () { exit(true); });
    res.querySelector('#pen-other').addEventListener('click', function () { exit(false); });
  }

  function exit(again) {
    var o = p.o;
    p.dead = true; cancelAnimationFrame(p.raf);
    window.removeEventListener('resize', resize);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    if (els.ro) els.ro.disconnect();
    if (els.play.parentNode) els.play.parentNode.removeChild(els.play);
    document.body.classList.remove('gm-playing', 'gm-pc');
    els = null; p = null;
    if (again) o.onAgain(); else o.onExit();
  }

  KC.penalty = { start: start };
  KC._penalty = { state: function () { return p; }, step: function (sec) { for (var t = 0; t < sec; t += 0.016) update(0.016); } };   // 테스트용
})();
