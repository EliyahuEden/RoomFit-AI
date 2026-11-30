"""The example suggestion must really do what its title says, and only locally."""

import importlib.util
import sys
from pathlib import Path
from types import ModuleType

import pytest

from roomfit.geometry import validate_scene
from roomfit.proposals.compare import issue_differences, scene_changes
from roomfit.proposals.operations import apply_operations

SCRIPT = Path(__file__).parents[4] / "scripts" / "example_suggestion.py"


def load_script() -> ModuleType:
    spec = importlib.util.spec_from_file_location("example_suggestion", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_example_fixes_two_problems_and_leaves_one() -> None:
    script = load_script()
    base = script.example_scene()
    candidate = apply_operations(base, script.EXAMPLE_OPERATIONS)

    introduced, resolved = issue_differences(validate_scene(base), validate_scene(candidate))

    assert [c.item_id for c in scene_changes(base, candidate)] == ["night"]
    assert introduced == []
    assert sorted(i.code.value for i in resolved) == ["access_blocked", "walkway_unreachable"]
    remaining = [i.code.value for i in validate_scene(candidate).issues if i.severity == "error"]
    assert remaining == ["door_swing_blocked"]
    assert "written by hand" in script.TITLE


def test_it_refuses_outside_the_local_setup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ROOMFIT_ENV", "production")
    monkeypatch.setattr(sys, "argv", ["example_suggestion.py", "--email", "a@example.test"])

    assert load_script().main() == 1
