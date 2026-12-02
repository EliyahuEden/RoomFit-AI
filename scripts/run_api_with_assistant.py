"""Run the local API with the assistant on, for trying it in development.

Reads the OpenAI key from apps/api/.env.openai (git-ignored) so it never
appears in launch.json, the shell history or the process arguments. Paid usage
is limited by ROOMFIT_LLM_MONTHLY_COST_CAP_USD, which defaults to $2 here.
"""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KEY_FILE = ROOT / "apps" / "api" / ".env.openai"

key = KEY_FILE.read_text(encoding="utf-8").strip() if KEY_FILE.exists() else ""
if not key:
    sys.exit(f"No key in {KEY_FILE}; the assistant stays off.")

os.environ["ROOMFIT_LLM_API_KEY"] = key
os.environ.setdefault("ROOMFIT_LLM_PROVIDER", "openai")
os.environ.setdefault("ROOMFIT_LLM_MODEL", "gpt-6-luna")
os.environ.setdefault("ROOMFIT_LLM_MONTHLY_COST_CAP_USD", "2")
os.environ.setdefault("ROOMFIT_JOBS_IN_PROCESS", "true")

import uvicorn

uvicorn.run(
    "roomfit.main:create_app",
    factory=True,
    app_dir=str(ROOT / "apps" / "api"),
    host="127.0.0.1",
    port=8100,
)
