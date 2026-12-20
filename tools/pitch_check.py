# -*- coding: utf-8 -*-
"""审判长候选音色的客观声学体检。
指标：基频中位数（越低越沉）、基频标准差（越小越稳）、语速（字/秒）、
      低频能量占比（胸腔共鸣，越高越厚）。
"""
import json, math, os, subprocess, sys, wave, struct

SR = 16000
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def decode(path):
    """mp3 -> 16k mono 16bit wav 到内存"""
    tmp = os.path.join(HERE, '.tmp_pitch.wav')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', path,
                    '-ac', '1', '-ar', str(SR), '-f', 'wav', tmp], check=True)
    w = wave.open(tmp, 'rb')
    n = w.getnframes()
    raw = w.readframes(n)
    w.close()
    os.remove(tmp)
    return list(struct.unpack('<%dh' % n, raw))


def f0_track(x):
    """帧级自相关基频估计，返回 (帧基频列表, 每帧能量列表)"""
    win, hop = 640, 320                 # 40ms / 20ms
    lo, hi = int(SR / 400), int(SR / 50)  # 50~400Hz
    out = []
    for s in range(0, len(x) - win, hop):
        fr = x[s:s + win]
        e = sum(v * v for v in fr) / win
        if e < 4.0e6:                    # 静音门限
            continue
        best, bi = -1.0, 0
        for lag in range(lo, hi):
            num = 0.0
            for i in range(win - lag):
                num += fr[i] * fr[i + lag]
            den = math.sqrt(sum(v * v for v in fr[:win - lag]) or 1)
            r = num / den / math.sqrt(sum(v * v for v in fr[lag:]) or 1)
            if r > best:
                best, bi = r, lag
        if best > 0.35 and bi:
            out.append((SR / bi, e))
    return out


def low_ratio(x):
    """80~200Hz 能量 / 全带能量，粗略衡量胸腔共鸣（先去直流）"""
    win, hop, k = 640, 320, 6          # 6 点滑动平均 ≈ 200Hz 低通
    tot = lo = 0.0
    for s in range(0, len(x) - win, hop):
        fr = x[s:s + win]
        e = sum(v * v for v in fr)
        if e < 4.0e6:
            continue
        m = e / win
        acc = 0.0
        sm = []
        for v in fr:
            acc += v - (sum(fr) / win)
            sm.append(acc)
        lp = 0.0
        for i in range(k, win):
            lp += (sm[i] - sm[i - k]) / k
        tot += e
        lo += lp * lp
    return lo / tot if tot else 0


def stats(track):
    """返回 (基频中位数, 起伏半音数)。起伏 = 12*log2(1+sd/mean)，1 半音≈可感知的语调变化"""
    fs = sorted(p for p, _ in track)
    if not fs:
        return 0, 0
    med = fs[len(fs) // 2]
    voiced = [f for f in fs if 0.6 * med < f < 1.6 * med]
    mean = sum(voiced) / len(voiced)
    var = sum((f - mean) ** 2 for f in voiced) / max(1, len(voiced))
    sd = math.sqrt(var)
    st = 12 * math.log(1 + sd / mean, 2) if mean else 0
    return med, st


def dur_of(path):
    p = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration',
                        '-of', 'default=nw=1:nk=1', path],
                       capture_output=True, text=True)
    try:
        return float(p.stdout.strip())
    except Exception:
        return 0.0


def main():
    man = json.load(open(os.path.join(ROOT, '稿本', 'samples', 'manifest.json'),
                        encoding='utf-8'))
    ids = sorted([k for k in man if k.startswith('judge')]) + ['clerk']
    rows = []
    for k in ids:
        m = man[k]
        p = os.path.join(ROOT, '稿本', 'samples', m['file'])
        d = m.get('duration') or dur_of(p)
        m['duration'] = d
        x = decode(p)
        tr = f0_track(x)
        med, sd = stats(tr)
        # 语速统一按「正文字数 / 时长」算，manifest 里的 chars 是计费字符，口径不同
        rate = len(m.get('text', '')) / d if d else 0
        rows.append(dict(id=k, voice=m['voice'], dur=d,
                         f0=med, sd=sd, rate=rate, low=low_ratio(x),
                         voiced=len(tr)))
        print('%-12s %-30s F0中位 %5.1fHz  起伏 %4.2f半音  语速 %4.2f字/秒  时长 %5.2fs'
              % (k, m['voice'].replace('Chinese (Mandarin)_', ''),
                 med, sd, rate, d))

    # 综合沉稳度：低音 + 稳 + 慢 加权（分值越高越沉稳）
    print('\n--- 沉稳度综合排序 ---')
    f0s = [r['f0'] for r in rows if r['id'].startswith('judge')]
    for r in rows:
        if not r['id'].startswith('judge'):
            continue
        s = (1 - (r['f0'] - min(f0s)) / (max(f0s) - min(f0s) or 1)) * 0.5 \
            + (1 - min(r['sd'] / 3.0, 1)) * 0.3 \
            + (1 - min(r['rate'] / 10.0, 1)) * 0.2
        r['score'] = s
    for r in sorted([r for r in rows if r['id'].startswith('judge')],
                    key=lambda r: -r['score']):
        print('  %s  %.3f' % (r['id'], r['score']))

    # 写回 manifest（cast 模式会丢掉 duration/chars，试听页需要）
    json.dump(man, open(os.path.join(ROOT, '稿本', 'samples', 'manifest.json'),
                        'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    # 供试听页展示的声学参数
    json.dump({r['id']: {'f0': round(r['f0'], 1), 'sd': round(r['sd'], 2),
                         'rate': round(r['rate'], 2), 'low': round(r['low'] * 100, 1),
                         'dur': round(r['dur'], 2)}
               for r in rows},
              open(os.path.join(ROOT, 'scripts', 'acoustics.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
