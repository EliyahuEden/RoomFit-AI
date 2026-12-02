"""The only things a model can do. Pure: no I/O, no database, no network.

Tools work on a candidate copy of one room, which the server binds before the
model sees anything. A model cannot name a project or a user, and there is no
tool that saves.

There is deliberately no tool to remove or resize furniture: a model could
otherwise "solve" a room by deleting, or shrinking, the user's real furniture.

Furniture is referred to by short aliases (f1, f2, ...), never database ids.
"""

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError

from roomfit.geometry import SceneDocument, validate_scene
from roomfit.geometry.models import (
    FootprintLength,
    FurnitureItem,
    HeightLength,
    ItemKind,
    Name,
    Position,
    Rotation,
)
from roomfit.geometry.report import Severity, ValidationReport
from roomfit.layout import LayoutOutcome, generate_layouts
from roomfit.proposals.compare import issue_differences, scene_changes
from roomfit.proposals.operations import (
    AddItem,
    InvalidOperation,
    MoveItem,
    NewItem,
    Operation,
    apply_operations,
)

TOOLS_VERSION = "2"
MAX_ADDED_ITEMS = 5
MAX_REPORTED_ISSUES = 25
# Within a run's deadline: the search stops here and returns what it has.
ARRANGE_TIME_LIMIT_S = 8.0

Alias = Annotated[str, StringConstraints(pattern=r"^[fn]\d{1,3}$")]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class _Args(BaseModel):
    model_config = ConfigDict(extra="forbid")


class NoArgs(_Args):
    pass


class MoveArgs(_Args):
    item: Alias
    x_mm: Position
    y_mm: Position


class RotateArgs(_Args):
    item: Alias
    rotation_deg: Rotation


class AddArgs(_Args):
    name: Name
    kind: ItemKind
    width_mm: FootprintLength
    depth_mm: FootprintLength
    height_mm: HeightLength
    x_mm: Position
    y_mm: Position
    rotation_deg: Rotation


class ArrangeArgs(_Args):
    keep_in_place: list[Alias] = Field(max_length=200)
    option: Annotated[int, Field(strict=True, ge=1, le=3)]


class Explanation(_Args):
    item: Alias
    reason: ShortText


class SubmitArgs(_Args):
    title: Title
    explanations: list[Explanation] = Field(min_length=1, max_length=30)


class ToolError(Exception):
    """Returned to the model so it can correct itself. Never carries a stack trace."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class Submission:
    title: str
    operations: list[Operation]
    # Keyed by real item id. Written by the model: shown as unverified.
    reasons: dict[str, str]


@dataclass(frozen=True)
class ToolOutcome:
    ok: bool
    content: str  # JSON text sent back to the model
    error_code: str | None = None
    # Validated arguments, for the trace. None when they did not validate.
    arguments: dict[str, Any] | None = None
    submission: Submission | None = None


# ---------------------------------------------------------------- definitions

_INT = {"type": "integer"}
_NUMBER = {"type": "number"}
_STRING = {"type": "string"}


def _tool(name: str, description: str, properties: dict[str, Any]) -> dict[str, Any]:
    # Strict schemas support no numeric or length limits, so every argument is
    # also validated here by the pydantic models above.
    return {
        "name": name,
        "description": description,
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": properties,
            "required": list(properties),
            "additionalProperties": False,
        },
    }


_ITEM = {**_STRING, "description": "A furniture alias such as f1, or n1 for one you added."}
_X = {**_NUMBER, "description": "Centre, millimetres from the left. Whole or half millimetres."}
_Y = {**_NUMBER, "description": "Centre, millimetres from the top. Whole or half millimetres."}
_TURN = {**_INT, "description": "Whole degrees 0-359, clockwise seen from above."}

TOOL_DEFINITIONS: list[dict[str, Any]] = [
    _tool(
        "get_room_scene",
        "Read the room: outline, doors, windows, fixed obstacles, walking preferences, "
        "and every piece of furniture as it currently stands in your draft.",
        {},
    ),
    _tool(
        "check_fit",
        "Run the fit engine on your draft. It alone decides what fits. Also says which "
        "problems your draft has fixed or introduced compared with the room as it is.",
        {},
    ),
    _tool(
        "move_furniture",
        "Move one piece of furniture in your draft. Does not change the user's room.",
        {"item": _ITEM, "x_mm": _X, "y_mm": _Y},
    ),
    _tool(
        "rotate_furniture",
        "Turn one piece of furniture in your draft about its centre.",
        {"item": _ITEM, "rotation_deg": _TURN},
    ),
    _tool(
        "add_furniture",
        "Add new furniture to your draft, only when the user asks for something that is "
        "not in the room. Its sizes will be marked as not yet confirmed.",
        {
            "name": _STRING,
            "kind": {"type": "string", "enum": [k.value for k in ItemKind]},
            "width_mm": _INT,
            "depth_mm": _INT,
            "height_mm": _INT,
            "x_mm": _X,
            "y_mm": _Y,
            "rotation_deg": _TURN,
        },
    ),
    _tool(
        "arrange_furniture",
        "Let RoomFit's layout search rearrange your draft. It tries many positions and "
        "returns only arrangements the fit engine passes with no conflicts, so prefer it "
        "over moving pieces one by one when several pieces or a door are involved. It "
        "may move every piece except locked ones, rugs, and the ones you list in "
        "keep_in_place. Option 1 is its best; 2 and 3 are different alternatives. "
        "Your draft becomes that option, and the reply says what moved.",
        {
            "keep_in_place": {
                "type": "array",
                "items": _ITEM,
                "description": "Pieces that must stay exactly where they are in your draft.",
            },
            "option": {**_INT, "description": "1, 2 or 3."},
        },
    ),
    _tool("start_over", "Discard your draft and return to the room as it is.", {}),
    _tool(
        "submit_proposal",
        "Send your draft to the user to review. Nothing changes unless they approve. "
        "Give one short reason for each piece of furniture you changed or added.",
        {
            "title": {**_STRING, "description": "A short plain description of the change."},
            "explanations": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {"item": _ITEM, "reason": _STRING},
                    "required": ["item", "reason"],
                    "additionalProperties": False,
                },
            },
        },
    ),
]


# ---------------------------------------------------------------- the session


@dataclass
class CandidateSession:
    """One run's private draft of one room."""

    base: SceneDocument
    new_id: Callable[[], str]
    _real: dict[str, str] = field(init=False)  # alias -> item id
    _moves: dict[str, MoveItem] = field(init=False, default_factory=dict)
    _added: dict[str, AddItem] = field(init=False, default_factory=dict)

    def __post_init__(self) -> None:
        self._real = {f"f{n}": item.id for n, item in enumerate(self.base.items, 1)}
        self._base_report = validate_scene(self.base)

    @property
    def operations(self) -> list[Operation]:
        base = {item.id: item for item in self.base.items}
        moves: list[Operation] = [
            move
            for item_id, move in self._moves.items()
            # A move back to where it started is not a change.
            if (move.x_mm, move.y_mm, move.rotation_deg)
            != (base[item_id].x_mm, base[item_id].y_mm, base[item_id].rotation_deg)
        ]
        return [*moves, *self._added.values()]

    def candidate(self) -> SceneDocument:
        operations = self.operations
        return apply_operations(self.base, operations) if operations else self.base

    def execute(self, name: str, raw: object) -> ToolOutcome:
        handlers: dict[str, tuple[type[_Args], Callable[[Any], dict[str, Any]]]] = {
            "get_room_scene": (NoArgs, self._read),
            "check_fit": (NoArgs, self._check),
            "move_furniture": (MoveArgs, self._move),
            "rotate_furniture": (RotateArgs, self._rotate),
            "add_furniture": (AddArgs, self._add),
            "arrange_furniture": (ArrangeArgs, self._arrange),
            "start_over": (NoArgs, self._start_over),
            "submit_proposal": (SubmitArgs, self._submit),
        }
        if name not in handlers:
            return _failure("unknown_tool", f"There is no tool called {name[:60]!r}.")
        model, handler = handlers[name]
        try:
            args = model.model_validate(raw)
        except ValidationError as error:
            first = error.errors()[0]
            where = ".".join(str(part) for part in first["loc"]) or "arguments"
            return _failure("invalid_arguments", f"{where}: {first['msg']}")
        logged = args.model_dump(mode="json")
        try:
            result = handler(args)
        except ToolError as error:
            return _failure(error.code, error.message, logged)
        except InvalidOperation as error:
            return _failure("not_allowed", str(error), logged)
        submission = result.pop("_submission", None)
        return ToolOutcome(ok=True, content=_json(result), arguments=logged, submission=submission)

    # ------------------------------------------------------------ handlers

    def _alias_of(self, item_id: str) -> str:
        return next(alias for alias, real in self._real.items() if real == item_id)

    def _item(self, alias: str) -> FurnitureItem:
        item_id = self._real.get(alias)
        item = next((i for i in self.candidate().items if i.id == item_id), None)
        if item is None:
            raise ToolError("unknown_item", f"There is no furniture called {alias}.")
        return item

    def _read(self, _: NoArgs) -> dict[str, Any]:
        scene = self.candidate()
        return {
            "units": "millimetres. x grows to the right, y grows downward.",
            "room": {
                "outline": [[v.x_mm, v.y_mm] for v in scene.room.vertices],
                "ceiling_height_mm": scene.room.ceiling_height_mm,
                "openings": [
                    o.model_dump(mode="json", exclude={"id"}) for o in scene.room.openings
                ],
                "opening_note": "wall_index n runs from outline corner n to the next. "
                "offset_mm is measured from that wall's near end: the end with the smaller x, "
                "or the smaller y when both ends share x. Walls may be at any angle.",
            },
            "fixed_obstacles": [o.model_dump(mode="json", exclude={"id"}) for o in scene.obstacles],
            "preferences": scene.rules.model_dump(mode="json"),
            "furniture": [
                {
                    "item": self._alias_of(item.id),
                    "front_is": "the +y side at rotation 0",
                    **item.model_dump(mode="json", exclude={"id", "dimension_source"}),
                    "sizes_confirmed_by_user": item.dimension_source == "user_confirmed",
                }
                for item in scene.items
            ],
        }

    def _summary(self, report: ValidationReport) -> dict[str, Any]:
        def describe(issues: list[Any]) -> list[dict[str, Any]]:
            return [
                {"problem": i.code.value, "detail": i.message} for i in issues[:MAX_REPORTED_ISSUES]
            ]

        introduced, resolved = issue_differences(self._base_report, report)
        errors = [i for i in report.issues if i.severity is Severity.ERROR]
        return {
            "status": report.status.value,
            "conflict_count": len(errors),
            "conflicts": describe(errors),
            "warnings": describe([i for i in report.issues if i.severity is Severity.WARNING]),
            "not_checked": [s.reason for s in report.checks_not_performed],
            "fixed_by_draft": describe(resolved),
            "introduced_by_draft": describe(introduced),
        }

    def _check(self, _: NoArgs) -> dict[str, Any]:
        return self._summary(validate_scene(self.candidate()))

    def _place(self, alias: str, x: float, y: float, rotation: int) -> dict[str, Any]:
        item_id = self._item(alias).id
        if item_id in self._added:
            added = self._added[item_id]
            updated = added.item.model_copy(update={"x_mm": x, "y_mm": y, "rotation_deg": rotation})
            self._added[item_id] = AddItem(op="add_item", item=updated)
        else:
            move = MoveItem(op="move_item", item_id=item_id, x_mm=x, y_mm=y, rotation_deg=rotation)
            # Checked on its own first, so a refusal leaves the draft as it was.
            if (x, y, rotation) != self._position_in_base(item_id):
                apply_operations(self.base, [move])
            elif next(i for i in self.base.items if i.id == item_id).locked:
                raise ToolError("not_allowed", "That item is locked.")
            self._moves[item_id] = move
        return self._summary(validate_scene(self.candidate()))

    def _position_in_base(self, item_id: str) -> tuple[float, float, int]:
        item = next(i for i in self.base.items if i.id == item_id)
        return item.x_mm, item.y_mm, item.rotation_deg

    def _move(self, args: MoveArgs) -> dict[str, Any]:
        item = self._item(args.item)
        return self._place(args.item, args.x_mm, args.y_mm, item.rotation_deg)

    def _rotate(self, args: RotateArgs) -> dict[str, Any]:
        item = self._item(args.item)
        return self._place(args.item, item.x_mm, item.y_mm, args.rotation_deg)

    def _add(self, args: AddArgs) -> dict[str, Any]:
        if len(self._added) >= MAX_ADDED_ITEMS:
            raise ToolError("limit", f"At most {MAX_ADDED_ITEMS} new items per suggestion.")
        item_id = self.new_id()
        operation = AddItem(
            op="add_item",
            item=NewItem(id=item_id, elevation_mm=0, access=[], **args.model_dump()),
        )
        apply_operations(self.base, [*self.operations, operation])
        self._added[item_id] = operation
        alias = f"n{len(self._added)}"
        self._real[alias] = item_id
        return {"item": alias, **self._summary(validate_scene(self.candidate()))}

    def _arrange(self, args: ArrangeArgs) -> dict[str, Any]:
        draft = self.candidate()
        kept = {self._item(alias).id for alias in args.keep_in_place}
        search_scene = draft.model_copy(
            update={
                "items": [
                    item.model_copy(update={"locked": True}) if item.id in kept else item
                    for item in draft.items
                ]
            }
        )
        result = generate_layouts(search_scene, seed=0, time_limit_s=ARRANGE_TIME_LIMIT_S)
        if result.outcome is not LayoutOutcome.FOUND:
            return {"arranged": False, "why": result.reasons, "note": "Your draft is unchanged."}
        if args.option > len(result.options):
            raise ToolError(
                "no_such_option", f"Only {len(result.options)} option(s) were found this time."
            )
        chosen = result.options[args.option - 1]
        moved = []
        for move in chosen.operations:
            alias = self._alias_of(move.item_id)
            self._place(alias, move.x_mm, move.y_mm, move.rotation_deg)
            moved.append(
                {
                    "item": alias,
                    "x_mm": move.x_mm,
                    "y_mm": move.y_mm,
                    "rotation_deg": move.rotation_deg,
                }
            )
        return {
            "arranged": True,
            "options_found": len(result.options),
            "moved": moved,
            "clear_floor_m2": round(chosen.scores.open_floor_area_mm2 / 1e6, 2),
            **self._summary(validate_scene(self.candidate())),
        }

    def _start_over(self, _: NoArgs) -> dict[str, Any]:
        self._moves.clear()
        self._added.clear()
        self._real = {a: i for a, i in self._real.items() if a.startswith("f")}
        return self._summary(self._base_report)

    def _submit(self, args: SubmitArgs) -> dict[str, Any]:
        operations = self.operations
        if not operations:
            raise ToolError("nothing_to_submit", "Your draft is the same as the room.")
        changed = {c.item_id for c in scene_changes(self.base, self.candidate())}
        reasons: dict[str, str] = {}
        for explanation in args.explanations:
            item_id = self._real.get(explanation.item)
            if item_id not in changed:
                raise ToolError("wrong_explanation", f"{explanation.item} is not changed.")
            reasons[item_id] = explanation.reason
        missing = sorted(self._alias_of(i) for i in changed - reasons.keys())
        if missing:
            raise ToolError("missing_explanation", f"Give a reason for: {', '.join(missing)}.")
        return {
            "submitted": True,
            "_submission": Submission(args.title, operations, reasons),
        }


def _json(value: object) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def _failure(code: str, message: str, arguments: dict[str, Any] | None = None) -> ToolOutcome:
    return ToolOutcome(
        ok=False,
        content=_json({"error": code, "message": message}),
        error_code=code,
        arguments=arguments,
    )
