"""Turn an uploaded photo into a clean copy: pixels only, no metadata.

Everything here runs locally with Pillow. The output is re-encoded from the
decoded pixels, so EXIF (including GPS position and camera serial numbers),
XMP, IPTC, comments and colour profiles are not carried over. Orientation is
applied to the pixels first, so the photo still shows the right way up.
"""

import io
import warnings
from dataclasses import dataclass

from PIL import Image, ImageFilter, ImageOps, ImageStat

# The formats a phone or browser produces. Anything else is refused even if it decodes.
ACCEPTED_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_PIXELS = 50_000_000
LONG_SIDE = 2560
THUMB_LONG_SIDE = 480
JPEG_QUALITY = 85
LOW_RESOLUTION_SHORT_SIDE = 1000
TOO_DARK = 45
TOO_BRIGHT = 235
COLOUR_COUNT = 5
# Blur: how strong the crispest edges are (the Laplacian at its top 0.1% of
# pixels), at a fixed size. A sharp photo has some crisp edge somewhere, even
# a plain room; a blurred one has none. Only a picture with real contrast can
# be called blurry, since a blank wall has no edges without being out of focus.
BLUR_SIDE = 800
EDGE_SHARE = 0.001
BLURRY_BELOW = 20
CONTRAST_ABOVE = 20.0
_LAPLACIAN = ImageFilter.Kernel((3, 3), [0, 1, 0, 1, -4, 1, 0, 1, 0], scale=1, offset=128)


class UnusablePhoto(Exception):
    """The file is not a photo RoomFit can use. The message is shown to the user."""


@dataclass(frozen=True)
class CleanPhoto:
    image: bytes
    thumbnail: bytes
    width: int
    height: int
    notes: list[str]
    colours: list[dict[str, object]]


def clean(data: bytes, max_pixels: int = MAX_PIXELS) -> CleanPhoto:
    try:
        with warnings.catch_warnings():
            # Pillow warns before refusing huge images; the size check below decides.
            warnings.simplefilter("ignore", Image.DecompressionBombWarning)
            source = Image.open(io.BytesIO(data))
            if source.format not in ACCEPTED_FORMATS:
                raise UnusablePhoto("Use a JPEG, PNG or WebP photo.")
            if source.width * source.height > max_pixels:
                limit = max_pixels // 1_000_000
                raise UnusablePhoto(
                    f"The photo has too many pixels. Use one under {limit} megapixels."
                )
            source.load()
    except UnusablePhoto:
        raise
    except (OSError, ValueError, Image.DecompressionBombError) as error:
        raise UnusablePhoto("The file could not be read as a photo.") from error

    upright = ImageOps.exif_transpose(source)
    rgb = _flatten(upright)
    rgb.thumbnail((LONG_SIDE, LONG_SIDE), Image.Resampling.LANCZOS)
    thumb = rgb.copy()
    thumb.thumbnail((THUMB_LONG_SIDE, THUMB_LONG_SIDE), Image.Resampling.LANCZOS)
    return CleanPhoto(
        image=_jpeg(rgb),
        thumbnail=_jpeg(thumb),
        width=rgb.width,
        height=rgb.height,
        notes=_notes(rgb, upright.size),
        colours=_colours(thumb),
    )


def _flatten(image: Image.Image) -> Image.Image:
    """Plain RGB pixels; transparency is laid on white."""
    if image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        white = Image.new("RGB", rgba.size, (255, 255, 255))
        white.paste(rgba, mask=rgba.getchannel("A"))
        return white
    # A fresh image holds no info dictionary from the source.
    return Image.frombytes("RGB", image.size, image.convert("RGB").tobytes())


def _jpeg(image: Image.Image) -> bytes:
    out = io.BytesIO()
    # No exif=, icc_profile= or comment= is passed, so none is written.
    image.save(out, "JPEG", quality=JPEG_QUALITY, optimize=True, progressive=True)
    return out.getvalue()


def _notes(image: Image.Image, original: tuple[int, int]) -> list[str]:
    notes = []
    if min(original) < LOW_RESOLUTION_SHORT_SIDE:
        notes.append("low_resolution")
    brightness = ImageStat.Stat(image.convert("L")).mean[0]
    if brightness < TOO_DARK:
        notes.append("too_dark")
    elif brightness > TOO_BRIGHT:
        notes.append("too_bright")
    if is_blurry(image):
        notes.append("blurry")
    return notes


def is_blurry(image: Image.Image) -> bool:
    grey = image.convert("L")
    grey.thumbnail((BLUR_SIDE, BLUR_SIDE), Image.Resampling.BILINEAR)
    if grey.width < 8 or grey.height < 8:
        return False
    if ImageStat.Stat(grey).stddev[0] <= CONTRAST_ABOVE:
        return False
    edges = grey.filter(_LAPLACIAN).crop((2, 2, grey.width - 2, grey.height - 2))
    histogram = edges.histogram()
    by_strength = [0] * 129
    for value, count in enumerate(histogram):
        by_strength[min(128, abs(value - 128))] += count
    needed = sum(histogram) * EDGE_SHARE
    seen = 0
    for strength in range(128, -1, -1):
        seen += by_strength[strength]
        if seen >= needed:
            return strength < BLURRY_BELOW
    return False


def _colours(image: Image.Image) -> list[dict[str, object]]:
    """The main colours and their share of the picture, largest first."""
    small = image.resize((64, 64), Image.Resampling.BILINEAR)
    quantized = small.quantize(colors=COLOUR_COUNT, method=Image.Quantize.MEDIANCUT)
    palette = quantized.getpalette() or []
    counts = sorted(quantized.getcolors() or [], reverse=True)
    total = sum(count for count, _ in counts) or 1
    result: list[dict[str, object]] = []
    for count, index in counts:
        if not isinstance(index, int):  # a palette image's colours are palette indexes
            continue
        r, g, b = palette[index * 3 : index * 3 + 3]
        result.append({"hex": f"#{r:02x}{g:02x}{b:02x}", "share": round(count / total, 3)})
    return result
