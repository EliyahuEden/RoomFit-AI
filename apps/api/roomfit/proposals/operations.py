"""The complete list of things a suggestion may do to a scene. Pure: no I/O.

A suggestion can only change furniture. It cannot touch the room, doors, windows,
obstacles, preferences or the confirmation that everything was entered, cannot
change an existing item's access space, cannot mark any size as confirmed, and
cannot move, resize, remove, lock or unlock a locked item.
Otherwise a suggestion could make a layout "pass" by weakening what is checked.
"""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from roomfit.geometry.models import (
    MAX_ACCESS_REQUIREMENTS,
    AccessRequirement,
    Appearance,
    DimensionSource,
    Elevation,
    FootprintLength,
    FurnitureItem,
    HeightLength,
    ItemId,
    ItemKind,
    Name,
    Position,
    Rotation,
    SceneDocument,
)

MAX_OPERATIONS = 50


class _Operation(BaseModel):
    model_config = ConfigDict(extra="forbid")


class MoveItem(_Operation):
    op: Literal["move_item"]
    item_id: ItemId
    x_mm: Position
    y_mm: Position
    rotation_deg: Rotation


class NewItem(_Operation):
    """A new piece of furniture. There is deliberately no dimension_source."""

    id: ItemId
    name: Name
    kind: ItemKind
    width_mm: FootprintLength
    depth_mm: FootprintLength
    height_mm: HeightLength
    elevation_mm: Elevation
    x_mm: Position
    y_mm: Position
    rotation_deg: Rotation
    access: list[AccessRequirement] = Field(max_length=MAX_ACCESS_REQUIREMENTS)
    # Looks only; the engine ignores it.
    appearance: Appearance | None = None


class AddItem(_Operation):
    op: Literal["add_item"]
    item: NewItem


class RemoveItem(_Operation):
    op: Literal["remove_item"]
    item_id: ItemId


class SetDimensions(_Operation):
    op: Literal["set_dimensions"]
    item_id: ItemId
    width_mm: FootprintLength
    depth_mm: FootprintLength
    height_mm: HeightLength


Operation = Annotated[MoveItem | AddItem | RemoveItem | SetDimensions, Field(discriminator="op")]


class InvalidOperation(ValueError):
    pass


def apply_operations(scene: SceneDocument, operations: list[Operation]) -> SceneDocument:
    """Return the candidate scene. `scene` is never modified.

    All operations apply, or none do.
    """
    items: dict[str, dict[str, Any]] = {item.id: item.model_dump() for item in scene.items}
    # Ids of everything that was there at the start, even if removed along the way.
    # Reusing one would swap an item out while the change list showed no difference.
    taken = set(items)

    def existing(item_id: str) -> dict[str, Any]:
        if item_id not in items:
            raise InvalidOperation(f"There is no furniture with id {item_id}.")
        # Every operation on an existing item changes it, so this one gate covers all.
        if items[item_id]["locked"]:
            raise InvalidOperation(
                f"{items[item_id]['name']} is locked, so suggestions can't change it."
            )
        return items[item_id]

    for operation in operations:
        if isinstance(operation, MoveItem):
            existing(operation.item_id).update(
                x_mm=operation.x_mm,
                y_mm=operation.y_mm,
                rotation_deg=operation.rotation_deg,
            )
        elif isinstance(operation, AddItem):
            if operation.item.id in taken:
                raise InvalidOperation(f"The id {operation.item.id} is already used.")
            taken.add(operation.item.id)
            items[operation.item.id] = {
                **operation.item.model_dump(),
                "dimension_source": DimensionSource.UNCONFIRMED,
                "locked": False,
            }
        elif isinstance(operation, RemoveItem):
            existing(operation.item_id)
            del items[operation.item_id]
        else:
            target = existing(operation.item_id)
            size = {
                "width_mm": operation.width_mm,
                "depth_mm": operation.depth_mm,
                "height_mm": operation.height_mm,
            }
            if any(target[key] != value for key, value in size.items()):
                # Sizes the user has not measured are never "confirmed".
                target.update(size, dimension_source=DimensionSource.UNCONFIRMED)

    try:
        # Everything is validated again as a whole: copying a model would not be.
        candidate = SceneDocument.model_validate(
            {
                **scene.model_dump(),
                "items": [FurnitureItem.model_validate(item) for item in items.values()],
            }
        )
    except ValidationError as error:
        reason = error.errors()[0]["msg"].removeprefix("Value error, ")
        raise InvalidOperation(f"The result would not be a valid room: {reason}") from error
    if candidate == scene:
        raise InvalidOperation("These operations change nothing.")
    return candidate
