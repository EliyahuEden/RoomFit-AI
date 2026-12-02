"""Checking an uploaded or generated GLB before it is stored.

Only the container and its JSON are read; nothing is executed or decoded. A
model is refused when it would load anything from outside the file, needs a
decoder the viewer doesn't ship, or is too heavy to draw smoothly.
"""

import json
import struct
from dataclasses import dataclass
from typing import Any

MAGIC = b"glTF"
JSON_CHUNK = 0x4E4F534A
BIN_CHUNK = 0x004E4942
# Extensions the browser's GLTFLoader reads with no extra files.
READABLE = {
    "KHR_materials_clearcoat",
    "KHR_materials_emissive_strength",
    "KHR_materials_ior",
    "KHR_materials_sheen",
    "KHR_materials_specular",
    "KHR_materials_transmission",
    "KHR_materials_unlit",
    "KHR_materials_volume",
    "KHR_mesh_quantization",
    "KHR_texture_transform",
}
MAX_COUNT = 50_000_000


class UnusableModel(Exception):
    """Why the file can't be used, in words for the user."""


@dataclass(frozen=True)
class ModelInfo:
    triangles: int


def _triangles(mode: int, count: int) -> int:
    if mode == 4:
        return count // 3
    if mode in (5, 6):  # strip, fan
        return max(0, count - 2)
    return 0  # points and lines draw no surface


def check(data: bytes, *, max_bytes: int, max_triangles: int) -> ModelInfo:
    if len(data) > max_bytes:
        raise UnusableModel(f"The model is larger than {max_bytes // (1024 * 1024)} MB.")
    if len(data) < 20 or data[:4] != MAGIC:
        raise UnusableModel("This isn't a GLB file. Export the model as binary glTF (.glb).")
    version, length = struct.unpack_from("<II", data, 4)
    if version != 2:
        raise UnusableModel("Only glTF 2.0 models can be used.")
    if length != len(data):
        raise UnusableModel("The file is incomplete or damaged.")
    chunk_length, chunk_type = struct.unpack_from("<II", data, 12)
    if chunk_type != JSON_CHUNK or 20 + chunk_length > len(data):
        raise UnusableModel("The file is incomplete or damaged.")
    try:
        gltf = json.loads(data[20 : 20 + chunk_length])
    except (UnicodeDecodeError, ValueError) as error:
        raise UnusableModel("The file is incomplete or damaged.") from error
    if not isinstance(gltf, dict):
        raise UnusableModel("The file is incomplete or damaged.")

    needed = set(gltf.get("extensionsRequired") or [])
    if {"KHR_draco_mesh_compression", "EXT_meshopt_compression"} & needed:
        raise UnusableModel("Compressed models can't be read. Export it without Draco or meshopt.")
    if needed - READABLE:
        raise UnusableModel(
            "The model needs features the viewer can't read: "
            + ", ".join(sorted(str(name) for name in needed - READABLE)[:3])
            + "."
        )

    def entries(name: str) -> list[dict[str, Any]]:
        value = gltf.get(name) or []
        if not isinstance(value, list) or not all(isinstance(v, dict) for v in value):
            raise UnusableModel("The file is incomplete or damaged.")
        return value

    for buffer in entries("buffers"):
        uri = buffer.get("uri")
        if uri is not None and not str(uri).startswith("data:"):
            raise UnusableModel("The model loads files from outside itself. Export one .glb file.")
    for image in entries("images"):
        uri = image.get("uri")
        if uri is not None and not str(uri).startswith("data:"):
            raise UnusableModel("The model's textures are separate files. Export one .glb file.")

    accessors = entries("accessors")
    meshes = entries("meshes")
    for accessor in accessors:
        value = accessor.get("count")
        if not isinstance(value, int) or not 0 <= value <= MAX_COUNT:
            raise UnusableModel("The file is incomplete or damaged.")

    def count(index: object) -> int:
        if not isinstance(index, int) or not 0 <= index < len(accessors):
            raise UnusableModel("The file is incomplete or damaged.")
        value = accessors[index].get("count")
        if not isinstance(value, int) or not 0 <= value <= MAX_COUNT:
            raise UnusableModel("The file is incomplete or damaged.")
        return value

    per_mesh = []
    for mesh in meshes:
        total = 0
        for primitive in mesh.get("primitives") or []:
            if not isinstance(primitive, dict):
                raise UnusableModel("The file is incomplete or damaged.")
            attributes = primitive.get("attributes") or {}
            if "POSITION" not in attributes:
                continue
            vertices = (
                count(primitive["indices"])
                if "indices" in primitive
                else count(attributes["POSITION"])
            )
            total += _triangles(int(primitive.get("mode", 4)), vertices)
        per_mesh.append(total)

    # A mesh drawn by several nodes is drawn several times.
    nodes = entries("nodes")
    used = [n["mesh"] for n in nodes if isinstance(n.get("mesh"), int)]
    if any(not 0 <= m < len(per_mesh) for m in used):
        raise UnusableModel("The file is incomplete or damaged.")
    triangles = sum(per_mesh[m] for m in used) if used else 0
    if triangles == 0:
        raise UnusableModel("The model has no surfaces to draw.")
    if triangles > max_triangles:
        raise UnusableModel(
            f"The model has {triangles:,} triangles; at most {max_triangles:,} can be drawn "
            "smoothly. Simplify it and export again."
        )
    return ModelInfo(triangles=triangles)
