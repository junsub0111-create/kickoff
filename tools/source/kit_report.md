# 유니폼 사진 자동 선택 보고

적용 대상(홈·어웨이·서드가 각각 별도 글이고 제품 사진 앞면이 있는 팀): 8팀

- 6장 모두 있음(6팀): arsenal, brentford, everton, fulham, leeds-united, newcastle-united
- 앞면만 있는 칸이 있는 팀: crystal-palace, manchester-united

  - crystal-palace: 뒷면 후보 없음 -> home, third
  - manchester-united: 뒷면 후보 없음 -> home, away

## 느슨한 기준으로 고른 칸 (엄격 기준에는 못 미쳐서 덜 확실함)

- bournemouth home: {'front': 'home-01.jpg', 'back': 'home-02.jpg'}
- brentford home: {'front': 'home-04.jpg', 'back': 'home-05.jpg'}
- coventry-city home: {'front': 'home-05.jpg', 'back': 'home-06.jpg'}
- coventry-city third: {'front': 'third-06.jpg'}
- fulham away: {'front': 'away-02.jpg', 'back': 'away-04.jpg'}
- liverpool home: {'front': 'home-01.jpg'}
- manchester-city away: {'front': 'away-01.jpg', 'back': 'away-03.jpg'}
- manchester-united third: {'front': 'third-06.jpg', 'back': 'third-08.jpg'}
- newcastle-united home: {'front': 'home-03.jpg', 'back': 'home-10.jpg'}
- newcastle-united away: {'front': 'away-01.jpg', 'back': 'away-03.jpg'}
- nottingham-forest home: {'front': 'home-01.jpg', 'back': 'home-03.jpg'}

## 따로 보고: 한 글에 여러 벌이 같이 있는 팀 (홈+어웨이 등)

- aston-villa: third (한 글에 여러 벌이 같이 있음: Aston Villa 26-27 Home, Away & Third Kits Leaked)

## 적용하지 않은 팀과 이유

- **aston-villa**
  - home: 합성·미확정·다른 시즌 글: Aston Villa 26-27 Home, Away & Third Kits Leaked
  - away: OK
  - third: 한 글에 여러 벌이 같이 있음: Aston Villa 26-27 Home, Away & Third Kits Leaked
- **bournemouth**
  - home: OK
  - away: OK
  - third: 옷만 있는 제품 사진을 찾지 못함: Bournemouth 26-27 Third Kit On-Pitch Debut
- **brighton-and-hove-albion**
  - home: 모음 페이지에 26-27 글 주소가 없음
  - away: 모음 페이지에 26-27 글 주소가 없음
  - third: OK
- **chelsea**
  - home: 합성·미확정·다른 시즌 글: Chelsea 27-28 Home Kit Leaked
  - away: 옷만 있는 제품 사진을 찾지 못함: Chelsea 26-27 Away Kit Debuted
  - third: OK
- **coventry-city**
  - home: OK
  - away: 옷만 있는 제품 사진을 찾지 못함: Coventry City 26-27 Away Kit Released
  - third: OK
- **hull-city**
  - home: OK
  - away: 옷만 있는 제품 사진을 찾지 못함: No More Kappa: Hull City 26-27 Premier League Away Kit Relea
  - third: 옷만 있는 제품 사진을 찾지 못함: Hull City 26-27 Third Kit Released
- **ipswich-town**
  - home: 모음 페이지에 26-27 글 주소가 없음
  - away: 모음 페이지에 26-27 글 주소가 없음
  - third: 옷만 있는 제품 사진을 찾지 못함: Black & Gold Ipswich Town 26-27 Third Kit Released
- **liverpool**
  - home: OK
  - away: OK
  - third: 옷만 있는 제품 사진을 찾지 못함: Liverpool 26-27 Third Kit On-Pitch Debut
- **manchester-city**
  - home: OK
  - away: OK
  - third: 옷만 있는 제품 사진을 찾지 못함: Manchester City Debut AI-Designed 26-27 Third Kit
- **nottingham-forest**
  - home: OK
  - away: 옷만 있는 제품 사진을 찾지 못함: Nottingham Forest Debut 26-27 Adidas Away Kit
  - third: OK
- **sunderland**
  - home: 옷만 있는 제품 사진을 찾지 못함: Sunderland 26-27 Home Kit Criticized Over Stripe Alignment F
  - away: OK
  - third: 합성·미확정·다른 시즌 글: Sunderland 26-27 Third Kit Leaked
- **tottenham-hotspur**
  - home: OK
  - away: 합성·미확정·다른 시즌 글: Insane Tottenham 26-27 Away Kit Leaked + Shorts
  - third: OK
