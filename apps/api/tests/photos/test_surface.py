"""Straightened, repeating surface textures from a patch of a photo."""

import io

import pytest
from PIL import Image, ImageDraw

from roomfit.photos.processing import is_blurry
from roomfit.photos.surface import (
    UnusablePatch,
    make_surface,
    perspective_coefficients,
    seamless,
)

W, H = 1000, 800
# A floor patch seen in perspective: wider at the bottom, nearer the camera.
QUAD = [(300, 300), (700, 300), (900, 700), (100, 700)]


def photo_with_quarters() -> bytes:
    """The patch split into four coloured quarters, drawn in perspective.

    Each quarter's corners are mapped into the photo with the same projective
    map the straightening inverts, so the far half looks smaller, as it would.
    """
    image = Image.new("RGB", (W, H), (255, 255, 255))
    draw = ImageDraw.Draw(image)
    a, b, c, d, e, f, g, h = perspective_coefficients([(float(x), float(y)) for x, y in QUAD], 2, 2)

    def at(u: float, v: float) -> tuple[float, float]:
        den = g * u + h * v + 1
        return (a * u + b * v + c) / den, (d * u + e * v + f) / den

    colours = {
        (0, 0): (200, 30, 30),
        (1, 0): (30, 200, 30),
        (0, 1): (30, 30, 200),
        (1, 1): (220, 200, 40),
    }
    for (i, j), colour in colours.items():
        corners = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
        draw.polygon(corners, fill=colour)
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


def fractions(points: list[tuple[int, int]]) -> list[tuple[float, float]]:
    return [(x / W, y / H) for x, y in points]


def test_a_patch_is_straightened_to_its_real_proportions() -> None:
    surface = make_surface(photo_with_quarters(), fractions(QUAD), 1200, 600)
    assert surface.width == 2 * surface.height
    # The repeat blend shifts quarters at the edges; the middle stays the original.
    image = Image.open(io.BytesIO(surface.image))
    w, h = image.size

    # Near the centre, each quarter is where it was marked: top-left red, etc.
    def near(x: float, y: float) -> tuple[int, ...]:
        return image.getpixel((int(x * w), int(y * h)))  # type: ignore[return-value]

    assert near(0.45, 0.45)[0] > 150 and near(0.45, 0.45)[1] < 100  # red
    assert near(0.55, 0.45)[1] > 150 and near(0.55, 0.45)[0] < 100  # green
    assert near(0.45, 0.55)[2] > 150 and near(0.45, 0.55)[0] < 100  # blue
    assert near(0.55, 0.55)[0] > 150 and near(0.55, 0.55)[1] > 150  # yellow
    assert surface.color.startswith("#") and len(surface.color) == 7


def test_a_tall_patch_is_taller_than_wide() -> None:
    surface = make_surface(photo_with_quarters(), fractions(QUAD), 300, 900)
    assert surface.height == 3 * surface.width or abs(surface.height - 3 * surface.width) <= 1


def test_opposite_edges_of_the_texture_meet() -> None:
    gradient = Image.linear_gradient("L").resize((200, 200)).convert("RGB")
    tile = seamless(gradient)
    top = [tile.getpixel((x, 0)) for x in range(0, 200, 10)]
    bottom = [tile.getpixel((x, 199)) for x in range(0, 200, 10)]
    # A plain gradient jumps from black to white across its edges; the tile doesn't.
    assert max(abs(a[0] - b[0]) for a, b in zip(top, bottom, strict=True)) <= 8  # type: ignore[index]


@pytest.mark.parametrize(
    ("corners", "message"),
    [
        ([(300, 300), (700, 700), (700, 300), (300, 700)], "in order"),
        ([(500, 400), (505, 400), (505, 405), (500, 405)], "too small"),
    ],
)
def test_unusable_patches_are_refused_with_a_reason(
    corners: list[tuple[int, int]], message: str
) -> None:
    with pytest.raises(UnusablePatch, match=message):
        make_surface(photo_with_quarters(), fractions(corners), 1000, 1000)


def test_a_blurred_photo_is_noted_but_a_plain_wall_is_not() -> None:
    sharp = Image.open(io.BytesIO(photo_with_quarters())).convert("RGB")
    draw = ImageDraw.Draw(sharp)
    for x in range(0, W, 40):
        draw.line([(x, 0), (x, H)], fill=(0, 0, 0), width=3)
    from PIL import ImageFilter

    assert not is_blurry(sharp)
    assert is_blurry(sharp.filter(ImageFilter.GaussianBlur(6)))
    assert not is_blurry(Image.new("RGB", (W, H), (230, 225, 215)))
