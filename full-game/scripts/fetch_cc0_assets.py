"""Download the CC0 (public domain) textures and props used by the integration center.

Source: Poly Haven (https://polyhaven.com), every asset CC0. Files land in assets-incoming/polyhaven/
and a manifest is written to public/assets/CREDITS.json. Re-runs skip files already downloaded.

Usage:  .venv\\Scripts\\python scripts\\fetch_cc0_assets.py
"""
from __future__ import annotations

import json
import pathlib
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "assets-incoming" / "polyhaven"
CREDITS = ROOT / "public" / "assets" / "CREDITS.json"
API = "https://api.polyhaven.com/files/"
HEADERS = {"User-Agent": "riwa-space-game-asset-fetch/1.0"}

# texture id -> maps to fetch (Poly Haven map names) and resolution
TEXTURES = {
    "smooth_concrete_floor": ("2k", ["Diffuse", "nor_gl", "arm"]),  # high-bay epoxy/concrete floor
    "dirty_carpet": ("1k", ["Diffuse", "nor_gl", "arm"]),  # office carpet tiles
    "rubber_tiles": ("1k", ["Diffuse", "nor_gl", "arm"]),  # gowning room floor
    "white_plaster_02": ("1k", ["Diffuse", "nor_gl", "arm"]),  # office walls
    "ceiling_interior": ("1k", ["Diffuse", "nor_gl", "arm"]),  # office ceiling tiles
    "metal_plate": ("1k", ["Diffuse", "nor_gl", "arm"]),  # integration stand deck
    "box_profile_metal_sheet": ("1k", ["Diffuse", "nor_gl", "arm"]),  # high-bay wall panels
}

MODELS = [
    "metal_office_desk", "modern_arm_chair_01", "desk_lamp_arm_01", "potted_plant_01", "potted_plant_02",
    "steel_frame_shelves_01", "plastic_crate_01", "plastic_crate_02", "tool_cart", "hand_truck",
    "korean_fire_extinguisher_01", "WetFloorSign_01", "binder_notebook", "clipboard", "office_notepads",
    "stationery_supplies", "classic_laptop", "CoffeeCart_01", "security_camera_01", "metal_toolbox",
    "industrial_storage_cart", "overhead_crane", "mounted_fluorescent_lights", "drawer_cabinet",
]
MODEL_RES = "1k"


def get_json(url: str) -> dict:
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=60) as r:
        return json.load(r)


def download(url: str, dest: pathlib.Path) -> int:
    if dest.exists() and dest.stat().st_size > 0:
        return 0
    dest.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=120) as r:
        data = r.read()
    dest.write_bytes(data)
    return len(data)


def main() -> None:
    manifest = {"source": "Poly Haven (https://polyhaven.com)", "license": "CC0 1.0", "textures": [], "models": []}
    total = 0
    for tex, (res, maps) in TEXTURES.items():
        files = get_json(API + tex)
        for m in maps:
            entry = files[m][res]["jpg"]
            total += download(entry["url"], OUT / "textures" / tex / pathlib.Path(entry["url"]).name)
        manifest["textures"].append({"id": tex, "url": f"https://polyhaven.com/a/{tex}", "resolution": res})
        print("texture", tex)
    for model in MODELS:
        files = get_json(API + model)
        g = files["gltf"][MODEL_RES]["gltf"]
        base = OUT / "models" / model
        total += download(g["url"], base / pathlib.Path(g["url"]).name)
        for rel, inc in g.get("include", {}).items():
            total += download(inc["url"], base / rel)
        manifest["models"].append({"id": model, "url": f"https://polyhaven.com/a/{model}"})
        print("model", model)
    CREDITS.parent.mkdir(parents=True, exist_ok=True)
    CREDITS.write_text(json.dumps(manifest, indent=2))
    print(f"downloaded {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
