"""Video -> depth map video (Depth Anything V2, near = white).

Usage:
    python make_depth_video.py INPUT.mp4 OUTPUT.mp4 [--model large|base|small] [--invert]
                               [--norm smooth|global] [--sigma 8]

Per-frame depth is relative, so normalizing frames independently flickers.
--norm smooth (default): each frame's 0.5-99.5 percentile range, smoothed over
  time with a Gaussian (sigma frames) -> full contrast per shot, no flicker.
--norm global: frames are scale/shift-aligned to their neighbours and share one
  range (keeps relative depth across a continuous shot, but flattens zoom-ins).
Effects layers (default on, --no-fx to disable): large black background is forced
far, glowing effects (flash, lightning) get a brightness-based depth (--fx-level,
or --bg-fx-level once a subject is on screen), and overlay text (green code, white
katakana/letters) gets its own flat layer (--text-level).
Original audio is copied into the output.
"""
import argparse
import os
import subprocess
import sys

import cv2
import numpy as np
import torch
import torch.nn.functional as F
from tqdm import tqdm
from transformers import AutoImageProcessor, AutoModelForDepthEstimation

MODELS = {
    "small": "depth-anything/Depth-Anything-V2-Small-hf",
    "base": "depth-anything/Depth-Anything-V2-Base-hf",
    "large": "depth-anything/Depth-Anything-V2-Large-hf",
}


def read_frames(path):
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        sys.exit(f"cannot open {path}")
    fps = cap.get(cv2.CAP_PROP_FPS)
    frames = []
    while True:
        ok, f = cap.read()
        if not ok:
            break
        frames.append(cv2.cvtColor(f, cv2.COLOR_BGR2RGB))
    cap.release()
    return frames, fps


@torch.no_grad()
def predict(frames, model_id, batch=4):
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if dev == "cuda" else torch.float32
    proc = AutoImageProcessor.from_pretrained(model_id)
    model = AutoModelForDepthEstimation.from_pretrained(model_id, torch_dtype=dtype).to(dev).eval()
    out = []
    for i in tqdm(range(0, len(frames), batch), desc="depth"):
        inp = proc(images=frames[i:i + batch], return_tensors="pt").to(dev)
        pred = model(pixel_values=inp["pixel_values"].to(dtype)).predicted_depth  # (B,h,w) disparity-like
        out.append(pred.float().cpu())
    return torch.cat(out).numpy()  # (N,h,w), larger = nearer


def fit(src, ref, step=4):
    """a, b minimizing ||a*src + b - ref||^2 on a subsampled grid."""
    s = src[::step, ::step].ravel()
    r = ref[::step, ::step].ravel()
    A = np.stack([s, np.ones_like(s)], 1)
    (a, b), *_ = np.linalg.lstsq(A, r, rcond=None)
    if not np.isfinite(a) or a <= 0:  # degenerate (e.g. black frame): keep as is
        return 1.0, 0.0
    return a, b


def sstep(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def fx_layers(rgb):
    """Split an RGB frame into soft masks for: large black background, overlay
    text (green code + white katakana/letters), and glow effects (flash, lightning).
    The depth model ignores glowing effects and text on black, so they get their
    own depth layers."""
    H, W = rgb.shape[:2]
    s = 1080 / H
    f = rgb.astype(np.float32) / 255
    r, g, b = f[..., 0], f[..., 1], f[..., 2]
    Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    mx, mn = f.max(-1), f.min(-1)
    chroma = mx - mn

    # background: dark areas wider than outline strokes (opening drops thin lines)
    dark = (Y < 0.07).astype(np.uint8)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(15 / s) | 1,) * 2)
    dark = cv2.morphologyEx(dark, cv2.MORPH_OPEN, k).astype(np.float32)
    dark = cv2.GaussianBlur(dark, (0, 0), 10 / s)

    # surroundings: glow sits inside a coloured halo, overlay text sits on black
    halo = cv2.GaussianBlur(chroma * (Y > 0.04), (0, 0), 18 / s)
    around = cv2.GaussianBlur(Y, (0, 0), 18 / s)  # text strokes are thin -> dim surroundings
    bright = sstep(Y, 0.18, 0.45)
    green = sstep(g - np.maximum(r, b), 0.12, 0.25)
    white = (sstep(0.3 - chroma / np.maximum(mx, 1e-3), 0, 0.15) * sstep(0.12 - halo, 0, 0.06)
             * sstep(0.45 - around, 0, 0.15))
    text = bright * np.maximum(green, white)

    glow = sstep(Y, 0.08, 0.6) * (1 - text)
    core = sstep(Y, 0.6, 0.95)
    return dark, text, glow, core


def smooth(x, sigma):
    r = int(3 * sigma)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    return np.convolve(np.pad(x, r, mode="edge"), k, mode="valid")


def stabilize(depth, frames):
    n = len(depth)
    detail = [cv2.cvtColor(cv2.resize(f, (320, 180)), cv2.COLOR_RGB2GRAY).std() for f in frames]
    anchor = int(np.argmax(detail))
    out = depth.copy()
    for order in (range(anchor + 1, n), range(anchor - 1, -1, -1)):
        prev = anchor
        for t in order:
            a, b = fit(depth[t], out[prev])
            out[t] = a * depth[t] + b
            prev = t
    return out, anchor


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--model", default="large", choices=MODELS)
    ap.add_argument("--invert", action="store_true", help="near = black instead of white")
    ap.add_argument("--norm", default="smooth", choices=["smooth", "global"],
                    help="smooth: per-frame range smoothed over time (default); global: one range for whole clip")
    ap.add_argument("--sigma", type=float, default=8.0, help="temporal smoothing (frames) for --norm smooth")
    ap.add_argument("--no-fx", action="store_true", help="plain model depth, no flash/text layers")
    ap.add_argument("--fx-level", type=float, default=0.85, help="depth (0-1, 1=near) of flash/lightning cores")
    ap.add_argument("--bg-fx-level", type=float, default=0.4,
                    help="glow depth when a subject is on screen (keeps glow behind it)")
    ap.add_argument("--text-level", type=float, default=0.3, help="depth (0-1, 1=near) of overlay text")
    ap.add_argument("--mode", default="overlay", choices=["overlay", "lift"],
                    help="overlay: effects/text on a black background get their own layers (dark sky scenes); "
                         "lift: keep model depth of a lit environment, push bright emissive things (hologram, "
                         "signs) toward the camera by --lift")
    ap.add_argument("--lift", type=float, default=0.18, help="depth added to bright pixels in --mode lift")
    ap.add_argument("--shape", action="append", default=[], metavar="A-B:W",
                    help="frames A..B: blend in an inverted-brightness shape map with weight W (0-1). "
                         "For dark subjects inside bright fire/glow that the depth model cannot see "
                         "(dark = near). Optional :R fades in/out over R frames. Repeatable, e.g. --shape 0-124:0.8 --shape 170-236:0.45:20")
    ap.add_argument("--shape-gamma", type=float, default=0.7, help="<1 brings out faint subjects in --shape")
    ap.add_argument("--cache", help="npy file to save/load raw model depth (skip inference on reruns)")
    args = ap.parse_args()

    frames, fps = read_frames(args.input)
    H, W = frames[0].shape[:2]
    print(f"{len(frames)} frames, {W}x{H} @ {fps:.3f} fps")

    if args.cache and os.path.exists(args.cache):
        raw = np.load(args.cache)
    else:
        raw = predict(frames, MODELS[args.model])
        if args.cache:
            np.save(args.cache, raw)
    # how much to trust model depth per frame: low when the frame is mostly black
    darkfrac = np.array([(cv2.cvtColor(cv2.resize(f, (320, 180)), cv2.COLOR_RGB2GRAY) < 18).mean() for f in frames])
    trust = smooth(sstep(0.78 - darkfrac, 0, 0.2), 4)
    empty = darkfrac > 0.9  # nearly black frames: model output is a guess
    if args.mode == "lift":
        trust = np.where(empty, 0.0, 1.0)
    print("trust per 10 frames:", np.round(trust[::10], 2).tolist())

    if args.norm == "global":
        depth, anchor = stabilize(raw, frames)
        g_lo, g_hi = np.percentile(depth[:, ::4, ::4], [0.5, 99.5])
        los, his = np.full(len(depth), g_lo), np.full(len(depth), g_hi)
        print(f"anchor frame {anchor}, global range {g_lo:.3f}..{g_hi:.3f}")
    else:
        # per-frame range, smoothed over time: full contrast in every shot, no flicker
        depth = raw
        pr = np.array([np.percentile(d[::2, ::2], [0.5, 99.5]) for d in depth])
        if empty.any() and not empty.all():  # keep guessed frames out of the range
            idx = np.arange(len(pr))
            for c in range(2):
                pr[empty, c] = np.interp(idx[empty], idx[~empty], pr[~empty, c])
        los, his = smooth(pr[:, 0], args.sigma), smooth(pr[:, 1], args.sigma)

    ff = subprocess.Popen(
        ["ffmpeg", "-y", "-v", "error",
         "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{W}x{H}", "-r", f"{fps}", "-i", "-",
         "-i", args.input, "-map", "0:v", "-map", "1:a?", "-c:a", "copy",
         "-c:v", "libx264", "-crf", "12", "-preset", "slow", "-pix_fmt", "yuv420p",
         "-movflags", "+faststart", "-shortest", args.output],
        stdin=subprocess.PIPE)
    # letterbox / black border rows+cols (black in every frame) -> depth 0
    mx = np.max([f.max(-1) for f in frames[::max(1, len(frames) // 40)]], axis=0)
    rows, cols = mx.max(1) < 24, mx.max(0) < 24

    def edge_run(m):
        a = int(np.argmin(m)) if not m.all() else len(m)
        b = int(np.argmin(m[::-1])) if not m.all() else 0
        return a, b
    t, bt = edge_run(rows)
    l, rt = edge_run(cols)
    print(f"black border: top {t}, bottom {bt}, left {l}, right {rt} px")

    # shape map: dark subject in bright surroundings -> near. Per-frame range, smoothed in time.
    shape_w = np.zeros(len(frames))
    for spec in args.shape:
        parts = spec.split(":")
        a, b = (int(x) for x in parts[0].split("-"))
        b = min(b, len(frames) - 1)
        w = np.full(b - a + 1, float(parts[1]))
        r = int(parts[2]) if len(parts) > 2 else 0  # fade in/out over R frames (mid-shot start/end)
        if r:
            ramp = np.clip((np.arange(b - a + 1) + 1) / r, 0, 1)
            w *= ramp if b == len(frames) - 1 else np.minimum(ramp, ramp[::-1])
        shape_w[a:b + 1] = w
    shape_on = shape_w > 0
    if shape_on.any():
        sv = np.array([1 - cv2.resize(f, (480, 270)).max(-1).astype(np.float32) / 255 for f in frames])
        sp = np.array([np.percentile(v, [3, 97]) for v in sv])
        s_lo = np.zeros(len(frames))
        s_hi = np.ones(len(frames))
        # smooth ranges separately inside each contiguous block (no bleeding across cuts)
        idx = np.flatnonzero(shape_on)
        blocks = np.split(idx, np.flatnonzero(np.diff(idx) > 1) + 1)
        for bl in blocks:
            s_lo[bl] = smooth(sp[bl, 0], 2)
            s_hi[bl] = np.maximum(smooth(sp[bl, 1], 2), s_lo[bl] + 0.2)  # no noise blow-up on flat frames
        print("shape frames:", [(int(bl[0]), int(bl[-1])) for bl in blocks])

    i = 0
    for d, lo, hi in tqdm(zip(depth, los, his), total=len(depth), desc="encode"):
        up = F.interpolate(torch.from_numpy(d)[None, None], size=(H, W), mode="bicubic", align_corners=False)[0, 0].numpy()
        g = np.clip((up - lo) / (hi - lo), 0, 1)
        if shape_on[i]:
            v = 1 - frames[i].max(-1).astype(np.float32) / 255
            v = cv2.GaussianBlur(v, (0, 0), 2)
            sh = np.clip((v - s_lo[i]) / (s_hi[i] - s_lo[i]), 0, 1) ** args.shape_gamma
            g = (1 - shape_w[i]) * g + shape_w[i] * sh
        if args.no_fx or shape_on[i]:
            pass
        elif args.mode == "lift" and not empty[i]:
            f = frames[i].astype(np.float32) / 255
            Y = 0.2126 * f[..., 0] + 0.7152 * f[..., 1] + 0.0722 * f[..., 2]
            holo = cv2.GaussianBlur(sstep(Y, 0.2, 0.55), (0, 0), 1.5)
            g = np.clip(g + args.lift * holo, 0, 1)
        else:
            dark, text, glow, core = fx_layers(frames[i])
            g = g * (1 - dark) * trust[i]  # black bg -> far; mostly-black frames: model is guessing
            # flash / lightning, brighter core = nearer. With a subject on screen the glow
            # sits behind it (bg_fx_level) and never paints over what the model sees as solid.
            amp = args.fx_level * (1 - trust[i]) + args.bg_fx_level * trust[i]
            fx = glow * amp * (0.55 + 0.45 * core)
            fx *= 1 - trust[i] * sstep(g, 0.35, 0.5)
            g = np.maximum(g, fx)
            g = np.maximum(g, text * args.text_level)  # overlay text: own flat layer behind the subject
        i += 1
        m = 10  # model edge response just inside the bars: repeat the row/col further in
        if t:
            g[t:t + m] = g[t + m]
        if bt:
            g[H - bt - m:H - bt] = g[H - bt - m - 1]
        if l:
            g[:, l:l + m] = g[:, l + m:l + m + 1]
        if rt:
            g[:, W - rt - m:W - rt] = g[:, W - rt - m - 1:W - rt - m]
        g[:t], g[H - bt:], g[:, :l], g[:, W - rt:] = 0, 0, 0, 0
        if args.invert:
            g = 1 - g
        ff.stdin.write((g * 255 + 0.5).astype(np.uint8).tobytes())
    ff.stdin.close()
    if ff.wait() != 0:
        sys.exit("ffmpeg failed")
    print("wrote", args.output)


if __name__ == "__main__":
    main()
