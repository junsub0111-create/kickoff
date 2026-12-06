// 팀별 대표 선수 소개 (직접 적는 파일). 비어 있으면 선수 탭에 이 영역이 나오지 않는다.
// 형식: 팀id: { name: "선수 이름", pos: "GK|DF|MF|FW"(선택), intro: "한두 문장 소개" }
// 예시(실제 값이 아니라 모양만 보여주는 예): "팀id": { name: "선수 이름", pos: "FW", intro: "소개 문장" }
// 선수 사진·생년월일은 넣지 않는다. 소개 문장은 확인한 공개 정보만 적는다.
window.DATA = window.DATA || {};
window.DATA.epl = window.DATA.epl || {};
window.DATA.epl.featured = {};
