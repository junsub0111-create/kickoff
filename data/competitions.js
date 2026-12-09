// 대회 목록. 대회를 추가할 때는 여기에 한 줄을 더하고 data/<id>/ 폴더에 데이터 파일만 넣는다.
// type: league | cup | international
// files: 대회를 선택했을 때 동적으로 불러올 스크립트(index.html 기준 상대 경로)
window.DATA = window.DATA || {};
window.DATA.competitions = [
  {
    id: "epl",
    name: "프리미어리그",
    en: "Premier League",
    type: "league",
    season: "2026-27",
    files: ["data/epl/teams.js", "data/epl/matches.js", "data/epl/players.js", "data/epl/featured.js", "data/epl/venues.js", "data/epl/kits.js", "data/epl/kit_images.js", "data/epl/careers.js", "data/epl/goals.js", "data/epl/match_details.js", "data/epl/team_links.js", "data/epl/news.js", "data/model.js"]
  }
];
