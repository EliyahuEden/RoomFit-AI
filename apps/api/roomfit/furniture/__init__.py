"""The furniture catalog: generic families with size variants and finishes.

The catalog is data (`catalog.json`), checked when it loads. Its sizes are
typical, not measurements of any real product, so items added from it are
`unconfirmed` until the user measures their own furniture. Finishes and model
shapes only change how an item looks; the fit engine sees its box alone.
"""

from roomfit.furniture.catalog import (
    CATALOG,
    Catalog,
    Family,
    Finish,
    FinishMaterial,
    Variant,
    load_catalog,
)

__all__ = [
    "CATALOG",
    "Catalog",
    "Family",
    "Finish",
    "FinishMaterial",
    "Variant",
    "load_catalog",
]
