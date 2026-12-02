"""A small, valid GLB: a unit box. The `fixture` provider returns it, and
tests upload it. It is never shown as a generated model."""

import json
import struct
from typing import Any

# 8 corners of a box 1 x 1 x 1 m, standing on the floor, centred on x and z.
_CORNERS = [(x, y, z) for x in (-0.5, 0.5) for y in (0.0, 1.0) for z in (-0.5, 0.5)]
_FACES = [
    (0, 1, 3),
    (0, 3, 2),
    (4, 6, 7),
    (4, 7, 5),
    (0, 4, 5),
    (0, 5, 1),
    (2, 3, 7),
    (2, 7, 6),
    (0, 2, 6),
    (0, 6, 4),
    (1, 5, 7),
    (1, 7, 3),
]


def _pad(data: bytes, filler: bytes) -> bytes:
    return data + filler * (-len(data) % 4)


def box_glb(*, extra: dict[str, Any] | None = None) -> bytes:
    positions = b"".join(struct.pack("<3f", *c) for c in _CORNERS)
    indices = _pad(b"".join(struct.pack("<3H", *f) for f in _FACES), b"\x00")
    binary = positions + indices
    gltf: dict[str, Any] = {
        "asset": {"version": "2.0", "generator": "RoomFit test fixture"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}],
        "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [0.8, 0.7, 0.6, 1]}}],
        "buffers": [{"byteLength": len(binary)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": len(positions), "target": 34962},
            {"buffer": 0, "byteOffset": len(positions), "byteLength": 72, "target": 34963},
        ],
        "accessors": [
            {
                "bufferView": 0,
                "componentType": 5126,
                "count": 8,
                "type": "VEC3",
                "min": [-0.5, 0, -0.5],
                "max": [0.5, 1, 0.5],
            },
            {"bufferView": 1, "componentType": 5123, "count": 36, "type": "SCALAR"},
        ],
    }
    gltf["meshes"][0]["primitives"][0]["material"] = 0
    gltf.update(extra or {})
    text = _pad(json.dumps(gltf, separators=(",", ":")).encode(), b" ")
    body = (
        struct.pack("<II", len(text), 0x4E4F534A)
        + text
        + struct.pack("<II", len(binary), 0x004E4942)
        + binary
    )
    return b"glTF" + struct.pack("<II", 2, 12 + len(body)) + body
