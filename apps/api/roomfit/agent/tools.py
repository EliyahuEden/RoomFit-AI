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
from typing import Annotated, Any, Literal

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
from roomfit.layout.design_rules import design_score
from roomfit.layout.minimal_change import Relation, Tier, place_new_item
from roomfit.proposals.compare import (
    DISRUPTIVE_MOVES,
    is_disruptive,
    issue_differences,
    moved_existing,
    scene_changes,
)
from roomfit.proposals.operations import (
    AddItem,
    InvalidOperation,
    MoveItem,
    NewItem,
    Operation,
    apply_operations,
)

TOOLS_VERSION = "3"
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


Profile = Literal["functional", "space", "balanced"]


class ArrangeArgs(_Args):
    keep_in_place: list[Alias] = Field(max_length=200)
    profile: Profile
    # Why a whole rearrangement is called for, rather than a smaller change.
    reason: ShortText


class PlaceArgs(_Args):
    name: Name
    kind: ItemKind
    width_mm: FootprintLength
    depth_mm: FootprintLength
    height_mm: HeightLength
    relation: Relation
    # The piece the relation refers to; "" for against_wall and anywhere.
    target: Alias | Literal[""]
    # The wall for against_wall, as in get_room_scene; -1 otherwise.
    wall: Annotated[int, Field(strict=True, ge=-1, le=63)]
    # May every unlocked piece move if nothing smaller works? Marked disruptive.
    allow_rearrange: Annotated[bool, Field(strict=True)]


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
        "place_new_furniture",
        "Add one new piece where the user wants it, moving as little as possible. RoomFit "
        "tries a spot where nothing else moves, then one where one piece makes way, then "
        "two, and only if allow_rearrange is true a whole new arrangement (marked "
        "disruptive). Every result passes the fit engine. If nothing works the reply "
        "says why, with measurements, and where else it would fit. Prefer this to "
        "add_furniture whenever the user says where the piece should go.",
        {
            "name": _STRING,
            "kind": {"type": "string", "enum": [k.value for k in ItemKind]},
            "width_mm": _INT,
            "depth_mm": _INT,
            "height_mm": _INT,
            "relation": {
                "type": "string",
                "enum": [r.value for r in Relation],
                "description": "in_front_of, beside or opposite the target piece; "
                "against_wall for a wall; anywhere.",
            },
            "target": {**_STRING, "description": 'The piece it relates to, or "".'},
            "wall": {**_INT, "description": "Wall index for against_wall, otherwise -1."},
            "allow_rearrange": {
                "type": "boolean",
                "description": "Only true when the user accepts the room being rearranged.",
            },
        },
    ),
    _tool(
        "arrange_furniture",
        "Let RoomFit's layout search rearrange your draft. This moves many pieces, so use "
        "it only when the user asks for a new arrangement or smaller changes cannot work, "
        "and say why in reason. It returns only arrangements the fit engine passes with "
        "no conflicts. It may move every piece except locked ones, rugs, and the ones "
        "you list in keep_in_place. profile picks the aim: functional (pieces where they "
        "are used best), space (most clear floor) or balanced. Your draft becomes that "
        "option, and the reply says what moved and how the design preferences scored.",
        {
            "keep_in_place": {
                "type": "array",
                "items": _ITEM,
                "description": "Pieces that must stay exactly where they are in your draft.",
            },
            "profile": {"type": "string", "enum": ["functional", "space", "balanced"]},
            "reason": {**_STRING, "description": "Why a rearrangement is needed."},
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
            "place_new_furniture": (PlaceArgs, self._place_new),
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
        chosen = next((o for o in result.options if o.profile == args.profile), None)
        if chosen is None:
            raise ToolError(
                "no_such_option",
                f"No {args.profile} option was found this time; found: "
                + ", ".join(o.profile for o in result.options),
            )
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
            "profile": chosen.profile_label,
            "moved": moved,
            "clear_floor_m2": round(chosen.scores.open_floor_area_mm2 / 1e6, 2),
            **self._disruption(),
            **self._summary(validate_scene(self.candidate())),
        }

    def _place_new(self, args: PlaceArgs) -> dict[str, Any]:
        if len(self._added) >= MAX_ADDED_ITEMS:
            raise ToolError("limit", f"At most {MAX_ADDED_ITEMS} new items per suggestion.")
        needs_target = args.relation in (Relation.IN_FRONT_OF, Relation.BESIDE, Relation.OPPOSITE)
        if needs_target and not args.target:
            raise ToolError("invalid_arguments", f"{args.relation.value} needs a target piece.")
        target = self._item(args.target) if needs_target else None
        draft = self.candidate()
        if args.relation is Relation.AGAINST_WALL and not 0 <= args.wall < len(draft.room.vertices):
            raise ToolError("invalid_arguments", "against_wall needs a wall of this room.")
        new = FurnitureItem.model_validate(
            {
                "id": self.new_id(),
                "name": args.name,
                "kind": args.kind,
                "width_mm": args.width_mm,
                "depth_mm": args.depth_mm,
                "height_mm": args.height_mm,
                "elevation_mm": 0,
                "x_mm": 0,
                "y_mm": 0,
                "rotation_deg": 0,
                "dimension_source": "unconfirmed",
                "access": [],
                "locked": False,
            }
        )
        plan = place_new_item(
            draft,
            new,
            args.relation,
            target_id=target.id if target else None,
            wall=args.wall if args.relation is Relation.AGAINST_WALL else None,
            allow_rearrange=args.allow_rearrange,
        )
        if not plan.found or plan.scene is None:
            return {
                "placed": False,
                "why": plan.reason,
                "fits_elsewhere": plan.alternatives,
                "note": "Your draft is unchanged. Tell the user it does not fit there, and why.",
            }
        before = {i.id: i for i in draft.items}
        moved = []
        for item in plan.scene.items:
            old = before.get(item.id)
            if old is None or (old.x_mm, old.y_mm, old.rotation_deg) == (
                item.x_mm,
                item.y_mm,
                item.rotation_deg,
            ):
                continue
            alias = self._alias_of(item.id)
            self._place(alias, item.x_mm, item.y_mm, item.rotation_deg)
            moved.append({"item": alias, "name": item.name})
        placed = next(i for i in plan.scene.items if i.id == new.id)
        operation = AddItem(
            op="add_item",
            item=NewItem(
                **placed.model_dump(
                    include={
                        "id",
                        "name",
                        "kind",
                        "width_mm",
                        "depth_mm",
                        "height_mm",
                        "elevation_mm",
                        "x_mm",
                        "y_mm",
                        "rotation_deg",
                        "access",
                    }
                )
            ),
        )
        apply_operations(self.base, [*self.operations, operation])
        self._added[new.id] = operation
        alias = f"n{len(self._added)}"
        self._real[alias] = new.id
        return {
            "placed": True,
            "item": alias,
            "x_mm": placed.x_mm,
            "y_mm": placed.y_mm,
            "rotation_deg": placed.rotation_deg,
            "room_to_use_it": [r.model_dump(mode="json") for r in placed.access],
            "how": {
                Tier.NO_MOVES: "nothing else moved",
                Tier.ONE_MOVE: "one piece moved to make way",
                Tier.TWO_MOVES: "two pieces moved to make way",
                Tier.REARRANGED: "the room was rearranged",
            }[plan.tier or Tier.NO_MOVES],
            "moved_to_make_way": moved,
            "fits_elsewhere": plan.alternatives,
            **self._disruption(),
            **self._summary(validate_scene(self.candidate())),
        }

    def _disruption(self) -> dict[str, Any]:
        """How much of the room the draft moves, and how the design scores changed."""
        draft = self.candidate()
        before = design_score(self.base, "balanced", report=self._base_report)
        after = design_score(draft, "balanced", before=self.base)
        old = {r.rule: r.score for r in before.rules}
        return {
            "disruptive": is_disruptive(self.base, draft),
            "disruptive_note": f"Moving {DISRUPTIVE_MOVES} or more existing pieces is a "
            "rearrangement: the user must confirm it, so say so plainly.",
            "pieces_moved": len(moved_existing(self.base, draft)),
            "design_score": {"before": round(before.total, 2), "after": round(after.total, 2)},
            "design_changes": [
                {
                    "rule": r.rule,
                    "before": round(old.get(r.rule, r.score), 2),
                    "after": round(r.score, 2),
                    "detail": r.detail,
                }
                for r in after.rules
                if abs(old.get(r.rule, r.score) - r.score) > 0.01
            ],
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
