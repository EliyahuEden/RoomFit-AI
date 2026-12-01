"""Uploaded photos come out as pixels only: no location, camera or other metadata."""

import io

import pytest
from PIL import Image, PngImagePlugin

from roomfit.photos.processing import UnusablePhoto, clean

GPS_IFD = 0x8825
ORIENTATION = 0x0112


def photo(size: tuple[int, int] = (1600, 1200), fmt: str = "JPEG", **save: object) -> bytes:
    image = Image.new("RGB", size, (180, 150, 120))
    # A second colour, so the picture is not uniform.
    image.paste((60, 80, 70), (0, 0, size[0] // 3, size[1]))
    out = io.BytesIO()
    image.save(out, fmt, **save)
    return out.getvalue()


def with_exif(orientation: int = 1) -> bytes:
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"  # camera make
    exif[0xA431] = "SERIAL-123456"  # body serial number
    exif[ORIENTATION] = orientation
    exif.get_ifd(GPS_IFD).update({1: "N", 2: (51.0, 30.0, 26.0), 3: "W", 4: (0.0, 7.0, 39.0)})
    return photo(exif=exif.tobytes(), comment=b"taken at home")


def test_location_camera_and_comments_are_removed() -> None:
    result = clean(with_exif())

    for output in (result.image, result.thumbnail):
        reopened = Image.open(io.BytesIO(output))
        assert dict(reopened.getexif()) == {}
        assert "icc_profile" not in reopened.info and "comment" not in reopened.info
        assert b"Exif" not in output and b"SERIAL-123456" not in output
        assert b"PhoneMaker" not in output and b"taken at home" not in output


def test_orientation_is_applied_to_the_pixels() -> None:
    # 6 means "rotate 90° clockwise to view": a landscape file shown as portrait.
    result = clean(with_exif(orientation=6))
    assert (result.width, result.height) == (1200, 1600)


def test_png_text_and_colour_profiles_are_removed() -> None:
    info = PngImagePlugin.PngInfo()
    info.add_text("Location", "12 Example Street")
    data = photo(fmt="PNG", pnginfo=info, icc_profile=b"\x00" * 128)
    result = clean(data)
    assert b"Example Street" not in result.image
    assert "icc_profile" not in Image.open(io.BytesIO(result.image)).info


def test_large_photos_are_scaled_down_and_get_a_thumbnail() -> None:
    result = clean(photo((4000, 3000)))
    assert (result.width, result.height) == (2560, 1920)
    assert max(Image.open(io.BytesIO(result.thumbnail)).size) == 480


def test_transparent_parts_become_white() -> None:
    image = Image.new("RGBA", (1200, 1200), (0, 0, 0, 0))
    out = io.BytesIO()
    image.save(out, "PNG")
    pixel = Image.open(io.BytesIO(clean(out.getvalue()).image)).convert("RGB").getpixel((5, 5))
    assert all(channel > 245 for channel in pixel)  # type: ignore[union-attr]


def test_quality_hints_and_main_colours() -> None:
    small_dark = io.BytesIO()
    Image.new("RGB", (800, 600), (10, 10, 12)).save(small_dark, "JPEG")
    assert clean(small_dark.getvalue()).notes == ["low_resolution", "too_dark"]

    result = clean(photo())
    assert result.notes == []
    shares = [c["share"] for c in result.colours]
    assert shares == sorted(shares, reverse=True) and abs(sum(shares) - 1) < 0.01  # type: ignore[arg-type]
    assert all(str(c["hex"]).startswith("#") and len(str(c["hex"])) == 7 for c in result.colours)


@pytest.mark.parametrize(
    ("data", "reason"),
    [
        (b"not an image at all", "could not be read"),
        (b"\xff\xd8\xff\xe0" + b"\x00" * 50, "could not be read"),
        (photo(fmt="GIF"), "JPEG, PNG or WebP"),
        (photo(fmt="BMP"), "JPEG, PNG or WebP"),
    ],
    ids=["text", "truncated-jpeg", "gif", "bmp"],
)
def test_files_that_are_not_usable_photos_are_refused(data: bytes, reason: str) -> None:
    with pytest.raises(UnusablePhoto, match=reason):
        clean(data)


def test_too_many_pixels_is_refused_before_decoding() -> None:
    out = io.BytesIO()
    Image.new("1", (8000, 7000)).save(out, "PNG")
    with pytest.raises(UnusablePhoto, match="too many pixels"):
        clean(out.getvalue())


def test_a_smaller_pixel_limit_can_be_set_for_small_machines() -> None:
    with pytest.raises(UnusablePhoto, match="under 1 megapixels"):
        clean(photo((1600, 1200)), max_pixels=1_000_000)
