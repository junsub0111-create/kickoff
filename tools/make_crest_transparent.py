"""팀 엠블럼(assets/crests/*.png)의 바깥 흰 배경을 투명하게 바꾼다 (다크 모드에서 흰 네모가 보이지 않게).

- 이미지 가장자리에서 이어진 '거의 흰색' 영역만 배경으로 본다. 엠블럼 안쪽의 흰 부분(테두리로 둘러싸인 곳)은 그대로 둔다.
- 배경과 맞닿은 가장자리 2픽셀은 흰색을 빼고 반투명으로 바꿔(color-to-alpha) 흰 테두리가 남지 않게 한다.
- 이미 바깥이 투명한 파일은 건너뛴다. 원본은 git 기록에 남아 있다.
사용: python -X utf8 -I tools/make_crest_transparent.py   (Pillow 필요, 개발 중 1회 실행)
"""
from collections import deque
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CRESTS = ROOT / "assets" / "crests"
WHITE = 228      # 세 채널이 모두 이 값보다 밝으면 배경 후보
FRINGE = 2       # 배경과 맞닿은 몇 픽셀까지 흰 기운을 뺄지


def process(path):
    im = Image.open(path).convert("RGBA")
    w, h = im.size
    px = im.load()
    edge = [(x, 0) for x in range(w)] + [(x, h - 1) for x in range(w)] + [(0, y) for y in range(h)] + [(w - 1, y) for y in range(h)]
    if sum(px[p][3] < 20 for p in edge) > len(edge) * 0.5:
        return "이미 투명 - 건너뜀"

    def whiteish(p):
        r, g, b, a = px[p]
        return a > 0 and min(r, g, b) >= WHITE

    # 1) 가장자리에서 이어진 흰 영역 찾기 (BFS)
    bg = bytearray(w * h)
    q = deque(p for p in edge if whiteish(p))
    for x, y in q:
        bg[y * w + x] = 1
    while q:
        x, y = q.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not bg[ny * w + nx] and whiteish((nx, ny)):
                bg[ny * w + nx] = 1
                q.append((nx, ny))

    # 2) 배경과의 거리(맞닿은 정도) 계산: FRINGE 픽셀까지만
    dist = [0 if bg[i] else 99 for i in range(w * h)]
    frontier = [i for i in range(w * h) if bg[i]]
    for d in range(1, FRINGE + 1):
        nxt = []
        for i in frontier:
            x, y = i % w, i // w
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if 0 <= nx < w and 0 <= ny < h:
                    j = ny * w + nx
                    if dist[j] > d:
                        dist[j] = d
                        nxt.append(j)
        frontier = nxt

    # 3) 배경은 완전 투명, 맞닿은 가장자리는 흰색을 빼서 반투명
    changed = 0
    for y in range(h):
        for x in range(w):
            i = y * w + x
            r, g, b, a = px[x, y]
            if bg[i]:
                px[x, y] = (r, g, b, 0)
                changed += 1
            elif dist[i] <= FRINGE and a > 0:
                al = max(255 - r, 255 - g, 255 - b) / 255  # 흰색에서 얼마나 먼지 = 남길 불투명도
                if al < 0.999:
                    al = max(al, 0.0)
                    if al == 0:
                        px[x, y] = (r, g, b, 0)
                    else:
                        un = lambda c: max(0, min(255, round((c - 255 * (1 - al)) / al)))
                        px[x, y] = (un(r), un(g), un(b), round(a * al))
                    changed += 1
    im.save(path, optimize=True)
    return "배경 %d%% 투명으로" % round(changed * 100 / (w * h))


def main():
    for f in sorted(CRESTS.glob("*.png")):
        print("%-32s %s" % (f.name, process(f)))


if __name__ == "__main__":
    main()
