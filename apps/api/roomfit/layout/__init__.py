"""Deterministic layout generator. Pure: no I/O, no model, no randomness beyond a seed.

The geometry engine is the only judge of whether a layout fits. The search here
only proposes arrangements; every one it returns has passed `validate_scene`.
"""

from roomfit.layout.generator import (
    MAX_ARRANGED_ITEMS,
    LayoutOption,
    LayoutOutcome,
    LayoutResult,
    StopReason,
    generate_layouts,
)
from roomfit.layout.scores import LayoutScores

__all__ = [
    "MAX_ARRANGED_ITEMS",
    "LayoutOption",
    "LayoutOutcome",
    "LayoutResult",
    "LayoutScores",
    "StopReason",
    "generate_layouts",
]
