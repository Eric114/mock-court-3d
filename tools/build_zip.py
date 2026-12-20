# -*- coding: utf-8 -*-
"""build_zip.py — 打分享包 ZIP。

用 Compress-Archive 打出来的包有两个毛病：条目分隔符是反斜杠、中文名不带 UTF-8 标记，
到了 macOS / Linux 上会解出一堆名字里带 "\" 的文件。这里用 zipfile 显式指定
正斜杠路径和 UTF-8 文件名标志（0x800），任何系统解开都是同样的目录结构。
"""
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENTRY = "模拟法庭3D互动课件.html"
OUT = os.path.join(ROOT, "稿本", "分享包", "模拟法庭3D互动课件_完整包.zip")

INCLUDE_DIRS = ["css", "js", "assets"]
# 打包时剔掉的构建产物：manifest.json 只是配音流程的台账，运行时不读它，
# 放进去会让「分享包 = 最小文件集合」这个说法对不上号
SKIP_NAMES = {"manifest.json"}


def main():
    stage = []
    entry_path = os.path.join(ROOT, ENTRY)
    if not os.path.isfile(entry_path):
        sys.exit("入口文件不存在：" + entry_path)
    stage.append((entry_path, ENTRY))

    for d in INCLUDE_DIRS:
        base = os.path.join(ROOT, d)
        for dirpath, _dirnames, filenames in os.walk(base):
            for fn in filenames:
                if fn in SKIP_NAMES:
                    continue
                full = os.path.join(dirpath, fn)
                rel = os.path.relpath(full, ROOT).replace(os.sep, "/")
                stage.append((full, rel))

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    if os.path.exists(OUT):
        os.remove(OUT)

    total = 0
    mp3 = 0
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for full, rel in stage:
            with open(full, "rb") as f:
                data = f.read()
            # 必须传字符串名而不是 ZipInfo：zipfile 写条目时会把 flag_bits 归零，
            # 自己设 0x800 会被抹掉；传字符串它才会按文件名重新判定并打上 UTF-8 标记
            zf.writestr(rel, data)
            total += 1
            if rel.endswith(".mp3"):
                mp3 += 1

    size = os.path.getsize(OUT) / 1024 / 1024
    print("ZIP 文件数 = %d | mp3 = %d | ZIP 体积 = %.1f MB" % (total, mp3, size))
    print("输出：", OUT)


if __name__ == "__main__":
    main()
