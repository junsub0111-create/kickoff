// 게임 탭의 포지션별 기본 능력치 (0~1). 실제 선수의 능력과는 무관한 게임 설정이에요.
// 선수의 포지션 그룹(GK/DF/MF/FW)으로만 정해지고, 선수마다 다르게 주지 않는다.
//   speed: 이동 속도 / shot: 슛 정확도 / pass: 패스 정확도 / def: 태클 성공 확률
window.DATA = window.DATA || {};
window.DATA.gameStats = {
  GK: { speed: 0.75, shot: 0.30, pass: 0.60, def: 0.95 },
  DF: { speed: 0.80, shot: 0.45, pass: 0.65, def: 0.85 },
  MF: { speed: 0.85, shot: 0.65, pass: 0.85, def: 0.65 },
  FW: { speed: 1.00, shot: 0.90, pass: 0.60, def: 0.40 }
};
