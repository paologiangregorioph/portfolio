"""Choose a signature color from the pixels below its visible strokes."""

from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from math import tanh
from pathlib import Path
import sys
from urllib.request import Request, urlopen

from PIL import Image, ImageOps


def signature_color(url, strokes, aspect_ratio):
    for attempt in range(3):
        try:
            request = Request(url, headers={"User-Agent": "PortfolioPhotoGenerator/1.0"})
            with urlopen(request, timeout=20) as response:
                raw = response.read()
            with Image.open(BytesIO(raw)) as original:
                photo = ImageOps.exif_transpose(original)
                width, height = photo.size
                right, bottom = width * .985, height * .985
                mark_width = width * (.37 if height > width else .29)
                box = (right - mark_width, bottom - mark_width * aspect_ratio, right, bottom)
                sample = photo.crop(tuple(map(round, box))).convert("L").resize((104, 24))
            # Favor the color that contrasts along most of the visible strokes.
            contrast = sum(
                tanh((sample.getpixel((x, y)) - 125) / 32) * alpha
                for x, y, alpha in strokes
            )
            return "black" if contrast >= 0 else "white"
        except Exception as error:
            if attempt == 2:
                raise RuntimeError(f"Impossibile analizzare {url}") from error


def main():
    urls = json.load(sys.stdin)
    signature_path = Path(sys.argv[1])
    with Image.open(signature_path) as signature:
        ratio = signature.height / signature.width
        mask = signature.convert("RGBA").getchannel("A").resize((104, 24))
        strokes = [
            (x, y, alpha)
            for y in range(24)
            for x in range(104)
            if (alpha := mask.getpixel((x, y))) >= 32
        ]
    if not strokes:
        raise ValueError("Firma senza tratti visibili")
    with ThreadPoolExecutor(max_workers=8) as pool:
        colors = pool.map(lambda url: signature_color(url, strokes, ratio), urls)
        json.dump(dict(zip(urls, colors)), sys.stdout)


if __name__ == "__main__":
    main()
