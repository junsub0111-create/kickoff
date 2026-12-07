// 다크 모드 / 일반 모드 전환. 선택은 이 브라우저의 localStorage에만 저장한다.
(function () {
  var btn = document.getElementById('theme-btn');
  if (!btn) return;
  var meta = document.querySelector('meta[name="theme-color"]');
  function apply(t) {
    document.documentElement.setAttribute('data-theme', t);
    var dark = t === 'dark';
    // 버튼에는 "누르면 바뀔 모드"를 적는다
    btn.textContent = dark ? '☀️ 밝게' : '🌙 어둡게';
    btn.setAttribute('aria-label', dark ? '일반(밝은) 모드로 바꾸기' : '다크(어두운) 모드로 바꾸기');
    btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    if (meta) meta.setAttribute('content', dark ? '#0f2a1b' : '#1b7a43');
  }
  apply(document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
  btn.addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    apply(next);
    try { localStorage.setItem('kc-theme', next); } catch (e) {}
  });
})();
