"""Bakes standalone/terrain/<site>.jpg and .json for `bun run build:page`.

Usage:
    pip install rasterio numpy pillow
    python scripts/bake_terrain.py [site-id ...]

Imagery is Sentinel-2 L2A true colour, elevation is Terrarium tiles; both are
public AWS open data and need no key. SITES must match src/data/launchSites.ts,
and the grids must match src/three/satelliteTerrainLoader.ts.
"""
import io
import json
import math
import sys
import urllib.request
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds

# id: (lat, lon, low-cloud Sentinel-2 scene)
SITES = {
    "chamonix": (45.9325, 6.8548, "32/T/LR/2023/9/S2A_32TLR_20230926_0_L2A"),
    "interlaken": (46.6975, 7.7985, "32/T/MS/2023/9/S2A_32TMS_20230926_0_L2A"),
    "oludeniz": (36.5306, 29.1764, "35/S/PA/2022/7/S2B_35SPA_20220728_0_L2A"),
    "yumyeongsan": (37.5758, 127.4932, "52/S/CG/2024/9/S2A_52SCG_20240923_0_L2A"),
    "torrey-pines": (32.8902, -117.2512, "11/S/MS/2024/8/S2A_11SMS_20240825_0_L2A"),
}
SCENE_URL = "/vsicurl/https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/{}/TCI.tif"
DEM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{}/{}/{}.png"
OUT = Path(__file__).resolve().parent.parent / "standalone" / "terrain"

EARTH_RADIUS_M = 6378137
HALF_SIZE_M = 6000
BASE_ZOOM = 13
DEM_ZOOM = 12
TEXTURE_PX = 2048
GRIDS = ((6000, 21), (1800, 15))  # (half span in metres, points per side)
GAMMA = 0.74  # lifts dark forest tones


def local_to_lat_lon(x, z, lat0, lon0):
    """Local frame: +X = west, +Z = north."""
    cos_lat = math.cos(math.radians(lat0))
    return (
        lat0 + math.degrees(z / EARTH_RADIUS_M),
        lon0 - math.degrees(x / (EARTH_RADIUS_M * cos_lat)),
    )


def tile_x(lon, zoom):
    return (lon + 180) / 360 * 2**zoom


def tile_y(lat, zoom):
    return (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2**zoom


def bake_imagery(site, lat, lon, scene):
    north, west = local_to_lat_lon(HALF_SIZE_M, HALF_SIZE_M, lat, lon)
    south, east = local_to_lat_lon(-HALF_SIZE_M, -HALF_SIZE_M, lat, lon)
    x0, x1 = (math.floor(tile_x(v, BASE_ZOOM)) for v in (west, east))
    y0, y1 = (math.floor(tile_y(v, BASE_ZOOM)) for v in (north, south))
    half = math.pi * EARTH_RADIUS_M
    tile = 2 * half / 2**BASE_ZOOM
    bounds = (-half + x0 * tile, half - (y1 + 1) * tile, -half + (x1 + 1) * tile, half - y0 * tile)
    with rasterio.open(SCENE_URL.format(scene)) as src:
        with WarpedVRT(src, crs="EPSG:3857", resampling=Resampling.cubic) as vrt:
            pixels = vrt.read(
                window=from_bounds(*bounds, transform=vrt.transform),
                out_shape=(3, TEXTURE_PX, TEXTURE_PX),
                resampling=Resampling.bilinear,
            )
    lut = [round(255 * (i / 255) ** GAMMA) for i in range(256)] * 3
    image = Image.fromarray(pixels.transpose(1, 2, 0)).point(lut)
    image.save(OUT / f"{site}.jpg", quality=86)


def bake_elevation(site, lat, lon):
    tiles = {}

    def pixel(px, py):
        key = (px // 256, py // 256)
        if key not in tiles:
            with urllib.request.urlopen(DEM_URL.format(DEM_ZOOM, *key), timeout=30) as res:
                image = Image.open(io.BytesIO(res.read())).convert("RGB")
            tiles[key] = np.asarray(image).astype(float)
        r, g, b = tiles[key][py % 256, px % 256]
        return r * 256 + g + b / 256 - 32768

    def elevation(point_lat, point_lon):
        px = tile_x(point_lon, DEM_ZOOM) * 256 - 0.5
        py = tile_y(point_lat, DEM_ZOOM) * 256 - 0.5
        ix, iy = math.floor(px), math.floor(py)
        fx, fy = px - ix, py - iy
        top = pixel(ix, iy) * (1 - fx) + pixel(ix + 1, iy) * fx
        bottom = pixel(ix, iy + 1) * (1 - fx) + pixel(ix + 1, iy + 1) * fx
        return top * (1 - fy) + bottom * fy

    values = []
    for half, count in GRIDS:
        steps = [-half + i / (count - 1) * 2 * half for i in range(count)]
        for z in steps:
            for x in steps:
                height = elevation(*local_to_lat_lon(x, z, lat, lon))
                values.append(round(float(max(0, height)), 1))  # sea floor becomes sea level
    (OUT / f"{site}.json").write_text(json.dumps(values))


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[1:] or SITES:
        site_lat, site_lon, site_scene = SITES[name]
        bake_imagery(name, site_lat, site_lon, site_scene)
        bake_elevation(name, site_lat, site_lon)
        print("baked", name)
