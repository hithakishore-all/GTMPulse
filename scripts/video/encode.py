#!/usr/bin/env python3
"""Encode recorded screencast frames into an MP4, make a poster, and a contact sheet for checking.

  python3 scripts/video/encode.py [--out scripts/video/out] [--name gtm-pulse-walkthrough]
Writes <out>/<name>.mp4, <out>/<name>-poster.jpg, <out>/check-*.jpg and <out>/chapters.json (video times).
"""
import argparse
import json
import os
import shutil
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(HERE / "out"))
    ap.add_argument("--name", default="gtm-pulse-walkthrough")
    a = ap.parse_args()
    out = Path(a.out)
    tl = json.loads((out / "timeline.json").read_text())
    chapters = json.loads((out / "chapters.json").read_text())
    frames, segs = tl["frames"], tl["segments"]

    # map recording time -> video time (segments are concatenated; gaps between them are cut)
    def vtime(t):
        acc = 0.0
        for s in segs:
            if t < s["start"]:
                return acc
            if t <= s["end"]:
                return acc + (t - s["start"])
            acc += s["end"] - s["start"]
        return acc

    lines = ["ffconcat version 1.0"]
    timed = []
    for s in segs:
        fs = [f for f in frames if s["start"] <= f["t"] <= s["end"] + 0.05]
        for i, f in enumerate(fs):
            nxt = fs[i + 1]["t"] if i + 1 < len(fs) else s["end"]
            d = max(0.001, nxt - f["t"])
            lines.append(f"file 'frames/{f['file']}'")
            lines.append(f"duration {d:.4f}")
            timed.append((vtime(f["t"]), f["file"]))
    lines.append(f"file 'frames/{timed[-1][1]}'")
    (out / "frames.ffconcat").write_text("\n".join(lines) + "\n")

    part = out / f"{a.name}.part.mp4"
    final = out / f"{a.name}.mp4"
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(out / "frames.ffconcat"),
           "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-movflags", "+faststart", "-an", str(part)]
    r = subprocess.run(cmd)
    if r.returncode != 0:
        raise SystemExit("ffmpeg failed")
    os.replace(part, final)

    # chapters in video time
    vch = [{"t": round(vtime(c["t"] + (0 if i == 0 else 0)), 1), "title": c["title"], "persona": c["persona"]} for i, c in enumerate(chapters)]
    vch[0]["t"] = 0.0
    (out / "chapters.video.json").write_text(json.dumps(vch, indent=1))

    def frame_at(vt):
        best = timed[0][1]
        for t, f in timed:
            if t <= vt:
                best = f
            else:
                break
        return out / "frames" / best

    # poster: the hero evidence step
    hero = next((c for c in vch if c["title"].startswith("Two signals")), vch[min(3, len(vch) - 1)])
    shutil.copy(frame_at(hero["t"] + 4), out / f"{a.name}-poster.jpg")

    # contact sheets: frame ~3 s after each chapter start, 4 per image
    picks = [frame_at(c["t"] + 3) for c in vch]
    for i in range(0, len(picks), 4):
        grp = picks[i:i + 4]
        while len(grp) < 4:
            grp.append(grp[-1])
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *sum([["-i", str(p)] for p in grp], []),
                        "-filter_complex", "[0][1]hstack[a];[2][3]hstack[b];[a][b]vstack,scale=1280:-1", str(out / f"check-{i // 4 + 1}.jpg")], check=True)
    dur = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(final)], capture_output=True, text=True).stdout.strip()
    print(f"{final.name}: {float(dur):.1f}s, {final.stat().st_size / 1e6:.1f} MB, {len(vch)} chapters")


if __name__ == "__main__":
    main()
