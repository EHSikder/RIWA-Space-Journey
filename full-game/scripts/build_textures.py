"""Convert the NASA source assets in assets-incoming/ into web-ready textures.

Usage (from the project root):
    python -m venv .venv
    .venv\\Scripts\\pip install -r scripts\\requirements.txt
    .venv\\Scripts\\python scripts\\build_textures.py

Sources (all NASA, see docs/01-space-mission-knowledge-base.md section 9):
    world.topo.bathy.200407.3x21600x10800.jpg   Blue Marble Next Generation (July)
    BlackMarble_2016_3km.jpg                    Black Marble 2016 night lights
    cloud_combined_8192.tif                     Visible Earth cloud composite
    lroc_color_16bit_srgb_8k.tif                SVS CGI Moon Kit, LROC WAC colour
    ldem_16.tif                                 SVS CGI Moon Kit, LOLA elevation (km, 16 px/deg)
    starmap_2020_8k.exr                         SVS Deep Star Maps 2020 (celestial, RA 0h at centre, RA increases to the left)

All maps are equirectangular: longitude -180..+180 left to right (stars: RA +180..-180),
latitude +90 at the top row.
"""
from __future__ import annotations

import pathlib
import sys

import numpy as np
import OpenEXR
import tifffile
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "assets-incoming"
OUT = ROOT / "public" / "assets" / "textures"

MOON_RADIUS_KM = 1737.4
# LOLA heights relative to 1737.4 km span roughly -9.1 km (Antoniadi) to +10.8 km (Selenean summit)
HEIGHT_OFFSET_KM = 11.0
HEIGHT_RANGE_KM = 22.0

SIZES = {"4k": (4096, 2048), "8k": (8192, 4096)}


def save_jpg(img: Image.Image, name: str, quality: int = 90) -> None:
    path = OUT / name
    img.save(path, "JPEG", quality=quality, optimize=True, progressive=True, subsampling=0)
    print(f"  wrote {name}  {img.size[0]}x{img.size[1]}  {path.stat().st_size / 1e6:.1f} MB")


def save_png(img: Image.Image, name: str) -> None:
    path = OUT / name
    img.save(path, "PNG", optimize=True)
    print(f"  wrote {name}  {img.size[0]}x{img.size[1]}  {path.stat().st_size / 1e6:.1f} MB")


def open_big_jpeg(path: pathlib.Path, min_size: tuple[int, int]) -> Image.Image:
    img = Image.open(path)
    img.draft("RGB", min_size)  # fast DCT downscale by a power of two, never below min_size
    return img.convert("RGB")


def earth_day() -> None:
    print("Earth day (Blue Marble NG)")
    img = open_big_jpeg(SRC / "world.topo.bathy.200407.3x21600x10800.jpg", SIZES["8k"])
    for tag, size in SIZES.items():
        save_jpg(img.resize(size, Image.LANCZOS), f"earth_day_{tag}.jpg", 90)


def earth_ocean_mask() -> None:
    """Water mask for specular sun glint, classified from Blue Marble topo-bathy colours.

    Ocean in topo-bathy is shaded from cyan (shallow) to almost-black navy (deep), always with blue
    dominant; land is green/brown/tan and ice is near-white. Blue >= green and blue well above red
    (relative, so the very dark deep-ocean pixels such as (2, 5, 20) still count) separates them.
    """
    print("Earth ocean mask")
    img = open_big_jpeg(SRC / "world.topo.bathy.200407.3x21600x10800.jpg", SIZES["4k"])
    rgb = np.asarray(img.resize(SIZES["4k"], Image.BOX), dtype=np.float32)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    water = (b >= g) & (b > 1.4 * r + 8)
    mask = Image.fromarray((water * 255).astype(np.uint8), "L").filter(ImageFilter.MedianFilter(5))
    save_png(mask, "earth_ocean_4k.png")


def earth_night() -> None:
    print("Earth night lights (Black Marble 2016)")
    img = open_big_jpeg(SRC / "BlackMarble_2016_3km.jpg", SIZES["8k"])
    for tag, size in SIZES.items():
        save_jpg(img.resize(size, Image.LANCZOS), f"earth_night_{tag}.jpg", 88)


def earth_clouds() -> None:
    print("Earth clouds")
    arr = tifffile.imread(SRC / "cloud_combined_8192.tif")
    img = Image.fromarray(arr).convert("L")
    for tag, size in SIZES.items():
        save_jpg(img.resize(size, Image.LANCZOS), f"earth_clouds_{tag}.jpg", 88)


def moon_color() -> None:
    print("Moon colour (LROC WAC, CGI Moon Kit)")
    arr = tifffile.imread(SRC / "lroc_color_16bit_srgb_8k.tif")  # uint16, already sRGB-encoded
    img = Image.fromarray((arr >> 8).astype(np.uint8), "RGB")
    for tag, size in SIZES.items():
        save_jpg(img.resize(size, Image.LANCZOS), f"moon_color_{tag}.jpg", 92)


def resize_float(a: np.ndarray, size: tuple[int, int]) -> np.ndarray:
    return np.asarray(Image.fromarray(a.astype(np.float32), "F").resize(size, Image.LANCZOS))


def moon_relief() -> None:
    """Tangent-space normal map (R=east, G=north, B=up) and RG16-encoded height map from LOLA."""
    print("Moon normal + height (LOLA, CGI Moon Kit)")
    h = tifffile.imread(SRC / "ldem_16.tif").astype(np.float64)  # km relative to 1737.4 km
    rows, cols = h.shape
    print(f"  LOLA height range {h.min():.2f} .. {h.max():.2f} km")
    dang = np.radians(180.0 / rows)
    lat = np.radians(90.0 - (np.arange(rows) + 0.5) * 180.0 / rows)
    coslat = np.maximum(np.cos(lat), 0.02)[:, None]

    dh_east = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) / (2 * MOON_RADIUS_KM * coslat * dang)
    up = np.vstack([h[:1], h[:-1]])
    down = np.vstack([h[1:], h[-1:]])
    dh_north = (up - down) / (2 * MOON_RADIUS_KM * dang)

    size = SIZES["4k"]
    nx = resize_float(-dh_east, size)
    ny = resize_float(-dh_north, size)
    nz = np.ones_like(nx)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / norm, ny / norm, nz / norm], axis=-1)
    save_jpg(Image.fromarray(np.round((n * 0.5 + 0.5) * 255).astype(np.uint8), "RGB"), "moon_normal_4k.jpg", 95)

    hs = resize_float(h, (2048, 1024))
    q = np.clip((hs + HEIGHT_OFFSET_KM) / HEIGHT_RANGE_KM, 0, 1) * 65535
    q = np.round(q).astype(np.uint32)
    rg = np.zeros((1024, 2048, 3), dtype=np.uint8)
    rg[..., 0] = q >> 8
    rg[..., 1] = q & 255
    save_png(Image.fromarray(rg, "RGB"), "moon_height_2k.png")


def stars() -> None:
    print("Stars (Deep Star Maps 2020)")
    rgb = OpenEXR.File(str(SRC / "starmap_2020_8k.exr")).channels()["RGB"].pixels.astype(np.float32)
    lin = np.clip(rgb, 0, 1)
    srgb = np.where(lin <= 0.0031308, 12.92 * lin, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
    img = Image.fromarray(np.round(srgb * 255).astype(np.uint8), "RGB")
    for tag, size in SIZES.items():
        save_jpg(img.resize(size, Image.LANCZOS), f"stars_{tag}.jpg", 92)


STEPS = {
    "earth_day": earth_day,
    "earth_ocean": earth_ocean_mask,
    "earth_night": earth_night,
    "earth_clouds": earth_clouds,
    "moon_color": moon_color,
    "moon_relief": moon_relief,
    "stars": stars,
}

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[1:] or STEPS:
        STEPS[name]()
