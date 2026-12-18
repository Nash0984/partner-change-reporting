#!/usr/bin/env python3
"""Checks finished walkthrough videos. Usage: python3 docs/videos/qc.py <folder> <name> [<name> ...]
Each name needs <name>.mp4, <name>.vtt and <name>.txt in the folder. Prints a table and exits 1 on any failure.

File:     1280x720, 25 fps, h264, yuv420p, no audio; no black frames; no still stretch over 5 s outside the two cards.
Captions: at most 140 characters, at most 25 words a sentence, no dashes, no Latin abbreviations, no filler words,
          shown long enough to read (4 words a second), in order, inside the video, and in step with the narration text.
Screen:   the thing a caption describes is outlined in gold at 2 of 3 moments while the caption is up."""
import io, json, re, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image

TITLE, END = 3.6, 4.4
SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
BAD_WORDS = re.compile(r"\b(utili[sz]e|leverage|robust|seamless|simply|just|easily|e\.g\.|i\.e\.|etc\.)\b", re.I)

def safe_artifact_path(folder_root: Path, name: str, suffix: str) -> Path:
    if not SAFE_NAME.fullmatch(name):
        raise ValueError(f"Invalid walkthrough name: {name!r}")
    candidate = (folder_root / f"{name}{suffix}").resolve()
    if not candidate.is_relative_to(folder_root):
        raise ValueError(f"Path escapes walkthrough folder: {candidate}")
    return candidate

def run(*a):
    return subprocess.run(a, capture_output=True, text=True)

def vtt_cues(path: Path):
    cues, block = [], []
    with path.open(encoding='utf8') as handle:
        content = handle.read()
    for line in content.split('\n') + ['']:
        if line.strip() == '':
            if len(block) >= 3 and '-->' in block[1]:
                a, b = [t.strip() for t in block[1].split('-->')]
                sec = lambda t: sum(float(x) * m for x, m in zip(t.split(':'), (3600, 60, 1)))
                cues.append((sec(a), sec(b), ' '.join(block[2:])))
            block = []
        else:
            block.append(line)
    return cues

def gold_pixels(video: Path, t: float):
    png = subprocess.run(['ffmpeg', '-loglevel', 'error', '-ss', f'{t:.2f}', '-i', str(video), '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], capture_output=True).stdout
    a = np.asarray(Image.open(io.BytesIO(png)).convert('RGB').crop((0, 0, 1280, 620))).astype(int)
    return int(((a[..., 0] > 235) & (a[..., 1] > 185) & (a[..., 1] < 225) & (a[..., 2] < 60)).sum())

def check(folder, name):
    folder_root = Path(folder).resolve()
    mp4 = safe_artifact_path(folder_root, name, '.mp4')
    vtt = safe_artifact_path(folder_root, name, '.vtt')
    txt = safe_artifact_path(folder_root, name, '.txt')
    fails, notes = [], []
    p = json.loads(run('ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt:format=duration', '-of', 'json', str(mp4)).stdout)
    streams, dur = p['streams'], float(p['format']['duration'])
    v = [s for s in streams if s['codec_type'] == 'video'][0]
    if (v['width'], v['height']) != (1280, 720): fails.append(f"size {v['width']}x{v['height']}")
    if v['r_frame_rate'] != '25/1': fails.append(f"frame rate {v['r_frame_rate']}")
    if v['codec_name'] != 'h264' or v['pix_fmt'] != 'yuv420p': fails.append(f"codec {v['codec_name']} {v['pix_fmt']}")
    if any(s['codec_type'] == 'audio' for s in streams): fails.append('has an audio track')
    out = run('ffmpeg', '-hide_banner', '-nostats', '-i', str(mp4), '-vf', 'blackdetect=d=0.1:pix_th=0.10,freezedetect=n=0.003:d=1', '-an', '-f', 'null', '-').stderr
    if 'black_start' in out: fails.append('black frames')
    freezes = [(float(a), float(b)) for a, b in zip(re.findall(r'freeze_start: ([\d.]+)', out), re.findall(r'freeze_duration: ([\d.]+)', out))]
    long_still = [(s, d) for s, d in freezes if d > 5 and s + d < dur - END + 0.5 and s > TITLE]
    if long_still: fails.append(f'still stretch over 5 s at {long_still[0][0]:.0f} s')
    cues = vtt_cues(vtt)
    with txt.open(encoding='utf8') as handle:
        narration = [l for l in handle.read().split('\n\n')[1:] if l.strip()]
    if len(cues) != len(narration): fails.append(f'{len(cues)} cues but {len(narration)} narration lines')
    last = 0
    for i, (a, b, text) in enumerate(cues, 1):
        words = len(text.split())
        if len(text) > 140: fails.append(f'caption {i} is {len(text)} characters')
        for s in re.split(r'(?<=[.!?]) ', text):
            if len(s.split()) > 25: fails.append(f'caption {i} has a {len(s.split())} word sentence')
        if re.search(r'[–—]|--', text): fails.append(f'caption {i} has a dash')
        m = BAD_WORDS.search(text)
        if m: fails.append(f'caption {i} uses "{m.group(0)}"')
        if (b - a) < words / 4: fails.append(f'caption {i} shows {b-a:.1f} s for {words} words')
        if a < last - 0.01 or b > dur: fails.append(f'caption {i} timing out of order or past the end')
        last = a
        if i - 1 < len(narration) and narration[i - 1].strip() != text.strip(): fails.append(f'caption {i} differs from the narration text')
        seen = sum(gold_pixels(mp4, a + (b - a) * f) >= 250 for f in (0.25, 0.55, 0.85))
        if seen < 2: fails.append(f'caption {i}: its target is outlined at only {seen} of 3 moments')
    return dur, len(cues), fails

if __name__ == '__main__':
    folder, names = sys.argv[1], sys.argv[2:]
    bad = 0
    for n in names:
        dur, c, fails = check(folder, n)
        print(f"{'FAIL' if fails else 'pass'}  {n:12} {dur:5.1f} s  {c:2} captions")
        for f in fails: print('      -', f)
        bad += bool(fails)
    sys.exit(1 if bad else 0)
