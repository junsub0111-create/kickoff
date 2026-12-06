# 유니폼 이미지 폴더

팀 상세 화면의 유니폼 카드에 보여줄 **사진(판매용 유니폼 이미지)** 을 넣는 곳이에요. 이미지가 없는 칸은 색상 데이터로 그린 일러스트로 대신 보여줘요.

## 파일 이름 규칙
```
assets/kits/<팀id>/<시즌>-<종류>-<면>.<확장자>
```
- 팀id: `data/epl/teams.js`의 id (예: `liverpool`, `manchester-city`, `brighton-and-hove-albion`)
- 시즌: `2022-23`, `2023-24`, `2024-25`, `2025-26`, `2026-27`
- 종류: `home`, `away`, `third`
- 면: `front`(앞면), `back`(뒷면)
- 확장자: `png`, `jpg`, `jpeg`, `webp`, `svg`

예) `assets/kits/liverpool/2024-25-home-front.png`, `assets/kits/liverpool/2024-25-home-back.png`

## 넣은 뒤
```
python -X utf8 -I tools/make_kit_image_index.py
```
이 명령이 `data/epl/kit_images.js`(이미지 목록)를 만들어요. 이미지를 넣거나 지울 때마다 다시 실행하고, 브라우저에서 Ctrl+F5로 새로 고치세요.

## 알아 두기
- 앞면만 있어도 돼요. 뒷면 파일이 없으면 그 카드의 뒷면은 "뒷면 이미지가 없어요"로 보여요.
- 2026-27 뒷면 사진이 있으면, 앱에서 고른 선수의 성과 등번호를 사진 위에 글자로 얹어요. 뒷면 사진은 유니폼이 이미지 가운데에 크게 나오는 것이 좋아요.
- 정사각형에 가깝고 배경이 단순한 이미지가 가장 잘 어울려요.
- 이미지의 출처와 이용 조건은 직접 기록해 두세요 (공개 배포 전에 확인이 필요해요).
