"""Write the API contract to contracts/openapi.json. Run with the API virtualenv."""

import json
from pathlib import Path

from roomfit.config import Settings
from roomfit.main import create_app

target = Path(__file__).resolve().parents[1] / "contracts" / "openapi.json"
schema = create_app(Settings(env="test")).openapi()
target.write_text(json.dumps(schema, indent=2, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
print(f"wrote {target}")
