"""Where a model's file lives in storage. Derived from its id alone."""

import uuid


def model_key(asset_id: uuid.UUID) -> str:
    return f"models/{asset_id}.glb"
