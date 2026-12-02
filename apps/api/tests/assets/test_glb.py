"""The GLB check: real glTF 2.0 binaries only, nothing from outside, within limits."""

import json
import struct

import pytest

from roomfit.assets.fixture import box_glb
from roomfit.assets.glb import UnusableModel, check

LIMITS = {"max_bytes": 1_000_000, "max_triangles": 1_000}


def rewrite(data: bytes, change: dict) -> bytes:
    """The box with its JSON chunk changed, keeping its binary chunk."""
    length = struct.unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20 : 20 + length])
    gltf.update(change)
    text = json.dumps(gltf).encode()
    text += b" " * (-len(text) % 4)
    rest = data[20 + length :]
    body = struct.pack("<II", len(text), 0x4E4F534A) + text + rest
    return b"glTF" + struct.pack("<II", 2, 12 + len(body)) + body


def test_a_box_has_twelve_triangles() -> None:
    assert check(box_glb(), **LIMITS).triangles == 12


def test_a_mesh_drawn_by_two_nodes_counts_twice() -> None:
    twice = rewrite(box_glb(), {"nodes": [{"mesh": 0}, {"mesh": 0}], "scenes": [{"nodes": [0, 1]}]})
    assert check(twice, **LIMITS).triangles == 24


@pytest.mark.parametrize(
    ("data", "reason"),
    [
        (b"\x89PNG\r\n\x1a\n" + b"\0" * 40, "isn't a GLB"),
        (box_glb()[:-4], "incomplete"),
        (b"glTF" + struct.pack("<II", 1, 20) + b"\0" * 8, "glTF 2.0"),
        (
            rewrite(box_glb(), {"buffers": [{"byteLength": 1, "uri": "https://x.test/a.bin"}]}),
            "outside itself",
        ),
        (rewrite(box_glb(), {"images": [{"uri": "texture.png"}]}), "separate files"),
        (rewrite(box_glb(), {"extensionsRequired": ["KHR_draco_mesh_compression"]}), "Compressed"),
        (rewrite(box_glb(), {"extensionsRequired": ["EXT_something_new"]}), "can't read"),
        (rewrite(box_glb(), {"nodes": [{}]}), "no surfaces"),
        (rewrite(box_glb(), {"nodes": [{"mesh": 3}]}), "damaged"),
        (rewrite(box_glb(), {"accessors": [{"count": -1}, {"count": 36}]}), "damaged"),
    ],
)
def test_unusable_files_are_refused_with_a_reason(data: bytes, reason: str) -> None:
    with pytest.raises(UnusableModel, match=reason):
        check(data, **LIMITS)


def test_size_and_triangle_limits() -> None:
    with pytest.raises(UnusableModel, match="larger than"):
        check(box_glb(), max_bytes=100, max_triangles=1_000)
    with pytest.raises(UnusableModel, match="at most 10 can be drawn"):
        check(box_glb(), max_bytes=1_000_000, max_triangles=10)


def test_embedded_data_and_readable_extensions_are_fine() -> None:
    data = rewrite(
        box_glb(),
        {
            "images": [{"uri": "data:image/png;base64,AA=="}],
            "extensionsRequired": ["KHR_texture_transform"],
        },
    )
    assert check(data, **LIMITS).triangles == 12
