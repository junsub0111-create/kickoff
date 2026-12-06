// 킥오프 캘린더: 앱 진입점 (1단계: 탭 전환만)
(function () {
  'use strict';

  var tabs = document.querySelectorAll('.tab');
  var views = document.querySelectorAll('.view');

  // 탭을 누르면 해당 화면만 보이게 한다
  function showView(name) {
    tabs.forEach(function (t) {
      var on = t.dataset.view === name;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    views.forEach(function (v) {
      v.classList.toggle('active', v.id === 'view-' + name);
    });
    window.scrollTo(0, 0);
  }

  // 다른 화면에서 탭을 바꿀 수 있게 공개 (예: 일정 → 내 팀 고르기)
  window.KC = window.KC || {};
  window.KC.showView = showView;

  tabs.forEach(function (t) {
    t.addEventListener('click', function () { showView(t.dataset.view); });
  });
})();
