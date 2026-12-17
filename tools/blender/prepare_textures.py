#!/usr/bin/env python3
"""Turns CC0 photo textures into the rig's surface textures, by hand, once.

    python3 tools/blender/prepare_textures.py SOURCE_DIR

SOURCE_DIR holds the unzipped ambientCG 1K-JPG downloads (one folder per
asset, e.g. SOURCE_DIR/Gravel043/Gravel043_1K-JPG_Color.jpg). Each output in
tools/blender/textures/ is a 512 x 512 grey detail map that averages to
textureGrey in src/data/rig/materials.json; the game and the bake tint it
with each material's colour, so it adds grain and wear without changing the
paint. The results are committed; every source has a row in
credits/ledger.json. Needs Python 3 with Pillow and numpy.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

HERE = Path(__file__).resolve().parent
SIZE = 512

# output name: (ambientCG asset, how to read it)
SOURCES = {
    "floor": ("DiamondPlate008A", "grain"),
    "pad": ("Gravel043", "grain"),
    "paint": ("PaintedMetal004", "scratches"),
}


def detail(img, how):
    """A grey detail map around 1.0: the photo's light and dark, colour taken out."""
    rgb = np.asarray(img, np.float32) / 255
    if how == "scratches":
        # Painted metal: bare scratches are grey (low saturation) against the paint.
        sat = rgb.max(axis=2) - rgb.min(axis=2)
        bare = np.clip((0.45 - sat) / 0.3, 0, 1)
        # Soft and faint: strong white flecks read as snow from the cab.
        bare = np.asarray(Image.fromarray((bare * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)), np.float32) / 255
        return 1.0 + 0.18 * bare
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    return lum / lum.mean()


def main():
    src = Path(sys.argv[1])
    grey = json.loads((HERE.parent.parent / "src/data/rig/materials.json").read_text())["textureGrey"]
    out = HERE / "textures"
    out.mkdir(exist_ok=True)
    for name, (asset, how) in SOURCES.items():
        img = Image.open(src / asset / f"{asset}_1K-JPG_Color.jpg").convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
        d = detail(img, how)
        d = d / d.mean()
        g = np.clip(d * grey, 0, 1)
        g = np.clip(g * (grey / g.mean()), 0, 1)  # clipping moved the mean a little
        Image.fromarray((g * 255 + 0.5).astype(np.uint8), "L").save(out / f"{name}.jpg", quality=90)
        print(f"{name}.jpg from {asset} ({how}), mean {g.mean():.3f}")


if __name__ == "__main__":
    main()
