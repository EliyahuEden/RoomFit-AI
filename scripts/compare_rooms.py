"""Compare an estimated room with the measured one. Run with the API virtualenv.

    python scripts/compare_rooms.py estimate.json measured.json

Each file is a scene document (as exported from RoomFit) or just its room.
Shape and appearance are scored separately (docs/10).
"""

import json
import sys
from dataclasses import asdict
from pathlib import Path

from roomfit.geometry.compare import compare_rooms
from roomfit.geometry.models import Room


def load(path: str) -> Room:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    return Room.model_validate(data.get("room", data))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    result = compare_rooms(load(sys.argv[1]), load(sys.argv[2]))
    print(json.dumps(asdict(result), indent=2))
