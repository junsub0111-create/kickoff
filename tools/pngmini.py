# -*- coding: utf-8 -*-
"""아주 작은 PNG 읽기 도구 (표준 라이브러리만 사용, 개발용). 8비트 회색/RGB/팔레트/RGBA, 인터레이스 없음만 지원한다.
decode(bytes) -> (너비, 높이, [[(r,g,b,a), ...] 행, ...])
"""
import struct
import zlib


def decode(data):
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("PNG가 아니에요")
    pos, chunks, plte, trns = 8, [], None, None
    ihdr = None
    while pos < len(data):
        n, typ = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + n]
        pos += 12 + n
        if typ == b"IHDR":
            ihdr = struct.unpack(">IIBBBBB", body)
        elif typ == b"PLTE":
            plte = body
        elif typ == b"tRNS":
            trns = body
        elif typ == b"IDAT":
            chunks.append(body)
    w, h, depth, ctype, _, _, interlace = ihdr
    if depth != 8 or interlace != 0 or ctype not in (0, 2, 3, 4, 6):
        raise ValueError("지원하지 않는 PNG 형식 (depth=%d, type=%d, interlace=%d)" % (depth, ctype, interlace))
    ch = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[ctype]
    raw = zlib.decompress(b"".join(chunks))
    stride = w * ch
    rows, prev, p = [], bytearray(stride), 0
    for _ in range(h):
        f = raw[p]
        cur = bytearray(raw[p + 1:p + 1 + stride])
        p += 1 + stride
        for i in range(stride):
            a = cur[i - ch] if i >= ch else 0
            b = prev[i]
            c = prev[i - ch] if i >= ch else 0
            if f == 1:
                cur[i] = (cur[i] + a) & 255
            elif f == 2:
                cur[i] = (cur[i] + b) & 255
            elif f == 3:
                cur[i] = (cur[i] + ((a + b) >> 1)) & 255
            elif f == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                cur[i] = (cur[i] + pr) & 255
        rows.append(cur)
        prev = cur
    out = []
    for cur in rows:
        line = []
        for x in range(w):
            if ctype == 6:
                line.append(tuple(cur[x * 4:x * 4 + 4]))
            elif ctype == 2:
                line.append((cur[x * 3], cur[x * 3 + 1], cur[x * 3 + 2], 255))
            elif ctype == 0:
                line.append((cur[x], cur[x], cur[x], 255))
            elif ctype == 4:
                line.append((cur[x * 2], cur[x * 2], cur[x * 2], cur[x * 2 + 1]))
            else:
                i = cur[x]
                a = trns[i] if trns and i < len(trns) else 255
                line.append((plte[i * 3], plte[i * 3 + 1], plte[i * 3 + 2], a))
        out.append(line)
    return w, h, out
