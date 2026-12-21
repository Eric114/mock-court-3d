#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""tts_gen.py — 批量生成角色语音（MiniMax 语音合成接口，可替换为其他厂商）

依赖：仅 Python 3 标准库。脚本不内置任何密钥，需要使用者自备账号并配置环境变量：

    MINIMAX_API_KEY    必填，自己在 MiniMax 开放平台申请的 API Key（不要写进仓库）
    MINIMAX_BASE_URL   可选，接口地址，默认 https://api.minimax.cn
    MINIMAX_TTS_MODEL  可选，模型名，默认 speech-2.8-hd

未配置 MINIMAX_API_KEY 时，脚本只打印配置方法并退出，不会发出任何请求。
想先看会发什么，可加 --dry-run（只打印请求体，不联网、不消耗额度）。

用法：
  python tools/tts_gen.py --mode cast    --out 稿本/samples    # 生成试听样例句
  python tools/tts_gen.py --mode lines   --out assets/audio    # 生成全量台词语音包
  python tools/tts_gen.py --mode closing --out assets/audio    # 生成学生发言的"收束句"

--mode cast    读 scripts/voice-cast.json，每个角色一条样例句 → {key}.mp3
--mode lines   读 scripts/lines-uniq.json + scripts/role-voice-map.json，
               每条台词一个 mp3 → {id}.mp3，并写 manifest.json
--mode closing 读 scripts/closing-lines.json，各当事人角色 × 3 类收束句。
               学生自己打的字没法预生成语音，但"我发言结束了"这句话可以：
               用该角色的音色念一句收束句，学生看到的是自己写的原文，
               听到的是这个角色的声音——比让系统合成音去念长句自然得多。

已存在的文件默认跳过（--force 覆盖），失败不中断，最后汇总。
换用别的语音合成服务：改写 request_tts() 里的地址与报文即可，其余流程不变。
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request

API_BASE = (os.environ.get("MINIMAX_BASE_URL") or "https://api.minimax.cn").rstrip("/")
DEFAULT_MODEL = os.environ.get("MINIMAX_TTS_MODEL") or "speech-2.8-hd"
KEY_ENVS = ("MINIMAX_API_KEY", "MINIMAX_KEY")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAP = 1.7          # 每次请求间隔，避开 RPM 限制
RETRY = 4
TIMEOUT = 120


def api_key():
    for name in KEY_ENVS:
        v = (os.environ.get(name) or "").strip()
        if v:
            return v
    return ""


def key_prompt():
    """没有密钥时给出的配置说明（不联网）"""
    if os.name == "nt":
        ex = '$env:MINIMAX_API_KEY = "自己的Key"'
    else:
        ex = 'export MINIMAX_API_KEY="自己的Key"'
    return (
        "未检测到环境变量 MINIMAX_API_KEY，已停止，未发出任何请求。\n"
        "请先到 MiniMax 开放平台申请自己的 API Key，再在本机终端设置（不要写进仓库）：\n"
        "  " + ex + "\n"
        "  Windows cmd:  set MINIMAX_API_KEY=自己的Key\n"
        "（可选）MINIMAX_BASE_URL 改接口地址，MINIMAX_TTS_MODEL 改模型名。\n"
        "如改用其他厂商的语音合成服务，修改本文件 request_tts() 中的地址与报文即可。\n"
        "只看请求体不联网：python tools/tts_gen.py --mode cast --out 稿本/samples --dry-run"
    )


class TtsError(RuntimeError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def build_payload(text, voice, model, speed=1.0, emotion="auto", pitch=0):
    vs = {"voice_id": voice, "speed": speed, "vol": 1.0, "pitch": pitch}
    if emotion and emotion != "auto":
        vs["emotion"] = emotion
    return {
        "model": model,
        "text": text,
        "stream": False,
        "voice_setting": vs,
        "audio_setting": {"sample_rate": 32000, "bitrate": 128000, "format": "mp3", "channel": 1},
        "output_format": "hex",
        "language_boost": "Chinese",
        "aigc_watermark": False,
    }


def request_tts(payload, key):
    """一次同步语音合成：返回 (mp3 字节, extra_info)。业务错误抛 TtsError。"""
    req = urllib.request.Request(
        API_BASE + "/v1/t2a_v2",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        method="POST",
    )
    req.add_header("Authorization", "Bearer " + key)
    req.add_header("Content-Type", "application/json")
    req.add_header("Accept", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            raw = resp.read()
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", "ignore")
        code, msg = str(exc.code), raw[:300]
        try:
            obj = json.loads(raw)
            br = obj.get("base_resp") or {}
            code = br.get("status_code", code)
            msg = br.get("status_msg") or msg
        except Exception:
            pass
        raise TtsError(code, "HTTP %s: %s" % (exc.code, msg))
    except urllib.error.URLError as exc:
        raise TtsError("", "网络错误 %s：%s" % (API_BASE, exc.reason))

    try:
        obj = json.loads(raw.decode("utf-8"))
    except Exception:
        raise TtsError("", "响应非 JSON：%s" % raw[:200].decode("utf-8", "ignore"))
    br = obj.get("base_resp") or {}
    code = br.get("status_code")
    if code not in (0, None):
        raise TtsError(code, "接口错误 %s：%s" % (code, br.get("status_msg")))
    audio_hex = (obj.get("data") or {}).get("audio")
    if not audio_hex:
        raise TtsError("", "接口未返回音频：%s" % json.dumps(obj, ensure_ascii=False)[:200])
    return bytes.fromhex(audio_hex), (obj.get("extra_info") or {})


def synth(text, voice, model, speed=1.0, emotion="auto", pitch=0):
    """带重试的合成：限流(1002)退避，内容敏感(1026)不重试。返回 (ok, 音频, 信息, 错误)。"""
    key = api_key()
    payload = build_payload(text, voice, model, speed, emotion, pitch)
    last = ""
    for attempt in range(RETRY):
        try:
            audio, info = request_tts(payload, key)
            return True, audio, info, ""
        except TtsError as exc:
            last = "code=%s %s" % (exc.code, exc)
            if str(exc.code) == "1026":          # 内容敏感：不做无意义重试
                return False, b"", {}, last
            if str(exc.code) == "1002":          # 限流：退避
                time.sleep(4 * (attempt + 1))
                continue
            time.sleep(2)
    return False, b"", {}, last


def main():
    ap = argparse.ArgumentParser(description="批量生成角色语音（需自备 MiniMax API Key）")
    ap.add_argument("--mode", choices=["cast", "lines", "closing"], default="cast")
    ap.add_argument("--out", required=True)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--only", default="", help="只处理 key 前缀，逗号分隔")
    ap.add_argument("--role", default="", help="只处理指定 roleKey，逗号分隔（如 judge）")
    ap.add_argument("--model", default=DEFAULT_MODEL, help="语音模型名，默认 %s" % DEFAULT_MODEL)
    ap.add_argument("--dry-run", action="store_true", help="只打印请求体，不联网、不消耗额度")
    args = ap.parse_args()

    out_dir = args.out if os.path.isabs(args.out) else os.path.join(ROOT, args.out)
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

    if args.dry_run:
        print("POST " + API_BASE + "/v1/t2a_v2")
        print("Authorization: Bearer <MINIMAX_API_KEY>")
        for j in jobs[:3]:
            print(json.dumps(build_payload(j["text"], j["voice"], args.model, j["speed"], j["emotion"], j.get("pitch", 0)),
                             ensure_ascii=False, indent=1))
        print("共 %d 条任务；以上为前 %d 条请求体，未联网。" % (len(jobs), min(3, len(jobs))))
        return 0

    if not api_key():
        print(key_prompt(), file=sys.stderr)
        return 2

    os.makedirs(out_dir, exist_ok=True)
    done = skip = fail = 0
    chars = 0
    manifest = {}
    for i, j in enumerate(jobs, 1):
        f = os.path.join(out_dir, j["id"] + ".mp3")
        if os.path.exists(f) and not args.force and os.path.getsize(f) > 2000:
            skip += 1
            manifest[j["id"]] = {"file": os.path.basename(f), "voice": j["voice"], "text": j["text"]}
            continue
        ok, audio, info, err = synth(j["text"], j["voice"], args.model, j["speed"], j["emotion"], j.get("pitch", 0))
        time.sleep(GAP)
        if ok:
            with open(f, "wb") as fh:
                fh.write(audio)
            done += 1
            dur = round((info.get("audio_length") or 0) / 1000.0, 2)
            used = info.get("usage_characters")
            chars += used or len(j["text"])
            manifest[j["id"]] = {
                "file": os.path.basename(f), "voice": j["voice"],
                "duration": dur, "chars": used, "text": j["text"],
            }
            print("[%d/%d] ok  %s  %ss  %s" % (i, len(jobs), j["id"], dur, j["text"][:18]))
        else:
            fail += 1
            print("[%d/%d] FAIL %s  %s" % (i, len(jobs), j["id"], err))

    mf = os.path.join(out_dir, "manifest.json")
    old = {}
    if os.path.exists(mf):
        try:
            old = json.load(open(mf, encoding="utf-8"))
        except Exception:
            old = {}
    old.update(manifest)
    with open(mf, "w", encoding="utf-8") as fh:
        json.dump(old, fh, ensure_ascii=False, indent=1)

    print("\n完成：新增 %d 跳过 %d 失败 %d，本次计费字符约 %d" % (done, skip, fail, chars))
    return 0 if fail == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
