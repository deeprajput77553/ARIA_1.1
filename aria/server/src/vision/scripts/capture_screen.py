# server/src/vision/scripts/capture_screen.py
# Clean screenshot capture + resized JPEG + 16x16 perceptual signature for ARIA Tier 5 Vision.
# Supports primary screen, selected multi-monitor bounds, active-window crop, and arbitrary regions.

import json
import os
import sys
from PIL import Image, ImageGrab

def compute_signature(rgb_img):
    """Returns a compact 16x16 grayscale byte array (0-255) for change detection."""
    small = rgb_img.convert("L").resize((16, 16), Image.Resampling.BILINEAR)
    return list(small.getdata())

def main():
    out_png = os.environ["ARIA_OUT_PNG"]
    out_jpg = os.environ["ARIA_OUT_JPG"]
    has_region = os.environ.get("ARIA_HAS_REGION") == "1"
    max_w = int(os.environ.get("ARIA_MAX_W", "1280"))
    quality = int(os.environ.get("ARIA_JPG_Q", "80"))

    if has_region:
        rx = int(os.environ.get("ARIA_RX", "0"))
        ry = int(os.environ.get("ARIA_RY", "0"))
        rw = max(1, int(os.environ.get("ARIA_RW", "1")))
        rh = max(1, int(os.environ.get("ARIA_RH", "1")))
        img = ImageGrab.grab(bbox=(rx, ry, rx + rw, ry + rh), all_screens=True)
        x, y = rx, ry
    else:
        img = ImageGrab.grab(all_screens=False)
        x, y = 0, 0

    w, h = img.size
    img.save(out_png, format="PNG")

    rgb = img.convert("RGB")
    signature = compute_signature(rgb)

    target_w, target_h = w, h
    if w > max_w:
        target_w = max_w
        target_h = max(1, int(round(h * (max_w / float(w)))))
        rgb = rgb.resize((target_w, target_h), Image.Resampling.LANCZOS)

    rgb.save(out_jpg, format="JPEG", quality=quality, optimize=True)

    print(json.dumps({
        "ok": True,
        "x": x,
        "y": y,
        "width": w,
        "height": h,
        "vlmWidth": target_w,
        "vlmHeight": target_h,
        "signature": signature,
    }))

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}), file=sys.stderr)
        sys.exit(1)
