#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""tts_gen.py — 用 MiniMax 批量生成角色语音

用法：
  python tools/tts_gen.py --mode cast   --out 稿本/samples          # 生成试听样例句
  python tools/tts_gen.py --mode lines  --out assets/audio          # 生成全量台词语音包
  python tools/tts_gen.py --mode closing --out assets/audio         # 生成学生发言的"收束句"

--mode cast   读 scripts/voice-cast.json，每个角色一条样例句 → {key}.mp3
--mode lines  读 scripts/lines-uniq.json + scripts/role-voice-map.json，
              每条台词一个 mp3 → {id}.mp3，并写 manifest.json
--mode closing 读 scripts/closing-lines.json，12 个当事人 × 3 类收束句。
              学生自己打的字没法预生成语音，但"我发言结束了"这句话可以：
              用该角色的音色念一句收束句，学生看到的是自己写的原文，
              听到的是这个角色的声音——比让系统合成音去念长句自然得多。

已存在的文件默认跳过（--force 覆盖），失败不中断，最后汇总。
"""
import argparse
import json
import os
import subprocess
import sys
import time

MM = r"C:/Users/Administrator/.workbuddy/skills/minimax-api/scripts/mm.py"
PY = sys.executable
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAP = 1.7          # 每次请求间隔，避开 RPM 限制
RETRY = 4


def _parse(stdout):
    """mm.py 输出的是多行 pretty JSON，整段解析"""
    s = (stdout or "").strip()
    try:
        return json.loads(s)
    except Exception:
        pass
    # 兜底：截取第一个 { 到最后一个 }
    i, j = s.find("{"), s.rfind("}")
    if i >= 0 and j > i:
        try:
            return json.loads(s[i:j + 1])
        except Exception:
            return {}
    return {}


def gen(text, voice, out_file, speed=1.0, emotion="auto", model="speech-2.8-hd", pitch=0):
    cmd = [
        PY, MM, "tts",
        "-t", text,
        "--voice", voice,
        "--speed", str(speed),
        "--pitch", str(pitch),
        "--emotion", emotion,
        "-m", model,
        "-o", out_file,
    ]
    last = ""
    for attempt in range(RETRY):
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
        info = _parse(p.stdout)
        if info.get("ok"):
            return True, info, ""
        last = (p.stdout or "") + (p.stderr or "")
        if "1002" in last:          # 限流：退避后重试
            time.sleep(4 * (attempt + 1))
            continue
        if "1026" in last:          # 内容敏感：不做无意义重试
            return False, {}, last[-300:]
        time.sleep(2)
    return False, {}, last[-300:]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["cast", "lines", "closing"], default="cast")
    ap.add_argument("--out", required=True)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--only", default="", help="只处理 key 前缀，逗号分隔")
    ap.add_argument("--role", default="", help="只处理指定 roleKey，逗号分隔（如 judge）")
    args = ap.parse_args()

    out_dir = args.out if os.path.isabs(args.out) else os.path.join(ROOT, args.out)
    os.makedirs(out_dir, exist_ok=True)
    only = [s for s in args.only.split(",") if s]
    roles = [s for s in args.role.split(",") if s]

    jobs = []
    if args.mode == "cast":
        cast = json.load(open(os.path.join(ROOT, "scripts", "voice-cast.json"), encoding="utf-8"))
        for r in cast["roles"]:
            jobs.append({
                "id": r["key"], "text": r["text"], "voice": r["voice"],
                "speed": r.get("speed", 1.0), "emotion": r.get("emotion", "auto"),
                "pitch": r.get("pitch", 0),
            })
    else:
        src = "lines-uniq.json" if args.mode == "lines" else "closing-lines.json"
        lines = json.load(open(os.path.join(ROOT, "scripts", src), encoding="utf-8"))
        rmap = json.load(open(os.path.join(ROOT, "scripts", "role-voice-map.json"), encoding="utf-8"))
        for ln in lines:
            rk = ln["roleKey"]
            cfg = rmap.get(rk) or rmap.get("_default")
            if not cfg:
                print("!! 缺少音色映射:", rk)
                continue
            jobs.append({
                "id": ln["id"], "roleKey": rk, "text": ln["text"], "voice": cfg["voice"],
                "speed": cfg.get("speed", 1.0), "emotion": cfg.get("emotion", "auto"),
                "pitch": cfg.get("pitch", 0),
            })

    if roles:
        jobs = [j for j in jobs if j.get("roleKey") in roles]
    if only:
        jobs = [j for j in jobs if any(j["id"].startswith(o) for o in only)]

    done = skip = fail = 0
    chars = 0
    manifest = {}
    for i, j in enumerate(jobs, 1):
        f = os.path.join(out_dir, j["id"] + ".mp3")
        if os.path.exists(f) and not args.force and os.path.getsize(f) > 2000:
            skip += 1
            manifest[j["id"]] = {"file": os.path.basename(f), "voice": j["voice"], "text": j["text"]}
            continue
        ok, info, err = gen(j["text"], j["voice"], f, j["speed"], j["emotion"], pitch=j.get("pitch", 0))
        time.sleep(GAP)
        if ok:
            done += 1
            chars += info.get("usage_characters", len(j["text"]))
            manifest[j["id"]] = {
                "file": os.path.basename(f), "voice": j["voice"],
                "duration": info.get("duration_sec"), "chars": info.get("usage_characters"),
                "text": j["text"],
            }
            print(f"[{i}/{len(jobs)}] ok  {j['id']}  {info.get('duration_sec')}s  {j['text'][:18]}")
        else:
            fail += 1
            print(f"[{i}/{len(jobs)}] FAIL {j['id']}  {err}")

    mf = os.path.join(out_dir, "manifest.json")
    old = {}
    if os.path.exists(mf):
        try:
            old = json.load(open(mf, encoding="utf-8"))
        except Exception:
            old = {}
    old.update(manifest)
    json.dump(old, open(mf, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    print(f"\n完成：新增 {done} 跳过 {skip} 失败 {fail}，本次计费字符约 {chars}")
    return 0 if fail == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
