"""A flat, repeating surface texture from a patch of a room photo.

The user marks the four corners of a patch of floor or wall as it appears in
the photo and gives its real width and height. The patch is straightened
(a perspective transform), its edges are blended so it repeats without a
visible seam, and its average colour is kept for viewers who can't load it.
Everything runs locally with Pillow.
"""

import io
import math
from dataclasses import dataclass

from PIL import Image, ImageChops, ImageStat

MAX_SIDE = 1024
MIN_SIDE = 64
# A marked patch smaller than this share of the photo has too few pixels.
MIN_AREA_SHARE = 0.005
JPEG_QUALITY = 88

# Corners are fractions of the photo's width and height, in this order as the
# patch is seen: the corner that becomes top-left, then top-right,
# bottom-right and bottom-left.
Corners = list[tuple[float, float]]


class UnusablePatch(Exception):
    """The marked patch can't be straightened. The message is shown to the user."""


@dataclass(frozen=True)
class Surface:
    image: bytes
    width: int
    height: int
    color: str


def make_surface(photo: bytes, corners: Corners, width_mm: int, height_mm: int) -> Surface:
    source = Image.open(io.BytesIO(photo)).convert("RGB")
    points = [(x * source.width, y * source.height) for x, y in corners]
    check_patch(points, source.width * source.height)
    out_w, out_h = output_size(points, width_mm, height_mm)
    flat = source.transform(
        (out_w, out_h),
        Image.Transform.PERSPECTIVE,
        perspective_coefficients(points, out_w, out_h),
        Image.Resampling.BICUBIC,
    )
    tile = seamless(flat)
    mean = ImageStat.Stat(tile).mean
    color = "#" + "".join(f"{round(channel):02x}" for channel in mean[:3])
    out = io.BytesIO()
    tile.save(out, "JPEG", quality=JPEG_QUALITY, optimize=True)
    return Surface(out.getvalue(), out_w, out_h, color)


def check_patch(points: list[tuple[float, float]], photo_area: float) -> None:
    if len(points) != 4:
        raise UnusablePatch("Mark exactly four corners.")
    crosses = []
    for i in range(4):
        (ax, ay), (bx, by), (cx, cy) = points[i], points[(i + 1) % 4], points[(i + 2) % 4]
        crosses.append((bx - ax) * (cy - by) - (by - ay) * (cx - bx))
    if not (all(c > 0 for c in crosses) or all(c < 0 for c in crosses)):
        raise UnusablePatch(
            "The corners must go around the patch in order, without the sides crossing."
        )
    area = (
        abs(
            sum(
                points[i][0] * points[(i + 1) % 4][1] - points[(i + 1) % 4][0] * points[i][1]
                for i in range(4)
            )
        )
        / 2
    )
    if area < MIN_AREA_SHARE * photo_area:
        raise UnusablePatch("The marked patch is too small. Mark a larger area.")


def output_size(
    points: list[tuple[float, float]], width_mm: int, height_mm: int
) -> tuple[int, int]:
    """The real proportions, at about the photo's own detail, never above MAX_SIDE."""
    longest_edge = max(math.dist(points[i], points[(i + 1) % 4]) for i in range(4))
    long_side = max(MIN_SIDE, min(MAX_SIDE, round(longest_edge)))
    if width_mm >= height_mm:
        return long_side, max(MIN_SIDE, round(long_side * height_mm / width_mm))
    return max(MIN_SIDE, round(long_side * width_mm / height_mm)), long_side


def perspective_coefficients(
    points: list[tuple[float, float]], width: int, height: int
) -> tuple[float, ...]:
    """Pillow's eight coefficients mapping each output pixel back into the photo."""
    targets = [(0.0, 0.0), (float(width), 0.0), (float(width), float(height)), (0.0, float(height))]
    rows: list[list[float]] = []
    values: list[float] = []
    for (x, y), (u, v) in zip(targets, points, strict=True):
        rows.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        values.append(u)
        rows.append([0, 0, 0, x, y, 1, -v * x, -v * y])
        values.append(v)
    return tuple(_solve(rows, values))


def _solve(matrix: list[list[float]], values: list[float]) -> list[float]:
    """Gaussian elimination with partial pivoting, for the small 8 x 8 system."""
    n = len(values)
    a = [row[:] + [value] for row, value in zip(matrix, values, strict=True)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(a[r][col]))
        if abs(a[pivot][col]) < 1e-12:
            raise UnusablePatch("The marked corners don't make a usable patch.")
        a[col], a[pivot] = a[pivot], a[col]
        for r in range(n):
            if r != col:
                factor = a[r][col] / a[col][col]
                for c in range(col, n + 1):
                    a[r][c] -= factor * a[col][c]
    return [a[i][n] / a[i][i] for i in range(n)]


def seamless(image: Image.Image) -> Image.Image:
    """Blends the image with a copy shifted by half its size, so opposite edges meet.

    Near the edges the shifted copy shows (its edges came from the middle of
    the image, so they continue each other); in the middle the original shows.
    """
    w, h = image.size
    shifted = ImageChops.offset(image, w // 2, h // 2)
    across = Image.new("L", (w, 1))
    across.putdata([_tent(x, w) for x in range(w)])
    down = Image.new("L", (1, h))
    down.putdata([_tent(y, h) for y in range(h)])
    mask = ImageChops.darker(across.resize((w, h)), down.resize((w, h)))
    return Image.composite(image, shifted, mask)


def _tent(i: int, size: int) -> int:
    """0 at either edge, 255 in the middle."""
    middle = (size - 1) / 2 or 1
    return round(255 * (1 - abs(i - middle) / middle))
