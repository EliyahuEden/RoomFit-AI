# 08 · Design scoring, layout profiles and minimal changes

The fit engine (`roomfit/geometry`) decides what *fits*: collisions, door swings,
access zones, walkways. It is unchanged by this work. On top of it, Milestone 3
adds **design preferences**: measurable rules about what a good arrangement looks
like. They rank arrangements that already pass the engine. They never make a
conflicting arrangement acceptable, and the interface always labels them as
preferences, not as fit problems.

Code:

| Part | File |
|---|---|
| What each piece is for | `apps/api/roomfit/layout/semantics.py` |
| Rules and weights | `apps/api/roomfit/layout/design_rules.py`, `design_rules.json` (versioned) |
| Three profiles | `apps/api/roomfit/layout/generator.py` |
| Smallest change first | `apps/api/roomfit/layout/minimal_change.py` |
| "Disruptive" | `apps/api/roomfit/proposals/compare.py` (`DISRUPTIVE_MOVES = 3`) |
| Benchmark | `apps/api/evals/layout_bench/`, `tests/layout/test_bench.py` |

## What each piece is for

Rules need to know that a "storage" piece is a bedside table, or that a "table"
is a coffee table. `item_function()` decides, in this order:

1. the name (`"Bedside table"`, `"Nightstand"`, `"TV unit"`, `"Coffee table"`,
   `"Dining chair"`, `"Bookcase"`, ...), in English;
2. the kind (`bed`, `wardrobe`, `desk`, `sofa`, `chair`, `rug`);
3. size for storage: low and small is a bedside table, low and wide a dresser.

**Limitation:** there is no stored `function` field yet. A piece named in another
language, or oddly ("Box 2"), counts as `other` and simply isn't scored by the
relation rules. Adding an optional `function` field to the scene (set by the
catalogue and the library) is the planned fix; it needs a schema change, so it
was left out of this milestone.

## The rules

Each rule returns a score from 0 to 1 and a sentence with the measurement behind
it. A rule that doesn't apply (no desk, no TV, no window position) is **left out**
of the total, not counted as zero.

| Rule | 1.0 when | Falls to 0 at |
|---|---|---|
| Headboard against a wall | back edge within 3 cm of a wall | 40 cm away |
| Bedside tables at the bed | within 6 cm of the bed's side, near the head | 40 cm aside / 90 cm along |
| Room to open storage | 70 cm clear in front of a wardrobe or dresser | 30 cm |
| Chair at the desk | chair in front of the desk, within reach | far away |
| Daylight at the desk | a window beside the desk (in front: 0.8; behind: 0.35) | no window |
| Sofa facing the TV | within 15° | 90° |
| Coffee table within reach | 35–50 cm from the sofa's front | 30 cm outside that band |
| Chairs at the dining table | every chair within its depth of a table, facing it | none |
| Clear space inside doors | nothing in the metre inside each door | fully filled |
| Walking routes | the engine finds no unreachable usable side | any unreachable |
| Tall pieces against walls | back within 5 cm of a wall | 40 cm out |
| Clear floor | largest clear rectangle ≥ 35% of the floor | none |
| Little moved (only when comparing with the room as it was) | nothing moved | `1 / (1 + cost)` |

**Movement cost** = for each moved piece, `size × (0.5 + metres moved + 0.5 × quarter turns)`,
where size is √(width × depth) in metres (about 1 for a wardrobe). So nudging a
bedside table costs little, and swinging the bed round costs a lot.

Nothing is assumed about sockets, radiators' heat, light switches or views. The
desk-light rule only uses windows the user has drawn.

## Three profiles

`design_rules.json` holds one weight per rule per profile. The total is the
weighted mean of the rules that apply.

| Rule | Space optimised | Functional | Balanced |
|---|---|---|---|
| Clear floor | **5** | 1 | 2.5 |
| Walking routes | 2 | 2 | 2 |
| Clear space inside doors | 2 | 2 | 2 |
| Tall pieces against walls | 1.5 | 1.5 | 1.5 |
| Headboard against a wall | 1 | **3** | 2 |
| Bedside tables at the bed | 0.5 | **3** | 2 |
| Room to open storage | 1 | 2 | 1.5 |
| Chair at the desk | 0.5 | **3** | 2 |
| Daylight at the desk | 0.5 | 2 | 1.5 |
| Sofa facing the TV | 0.5 | **3** | 2 |
| Coffee table within reach | 0.5 | 2 | 1.5 |
| Chairs at the dining table | 0.5 | 2 | 1.5 |
| Little moved | 1 | 1 | **2.5** |

The generator still runs the same backtracking search, which guarantees every
option passes the engine. It now tries the positions that suit each piece first
(headboard to a wall, bedside tables at the head of the bed, chairs at desks and
tables, coffee table 42.5 cm in front of the sofa, TV opposite the sofa), collects
a pool of up to 8 engine-passing arrangements, and then **chooses in turn**:

1. Functional takes the best arrangement by its weights;
2. Space optimised takes the best of the rest by its weights;
3. Balanced takes the best of what is left.

Trade-off: when one arrangement is best at everything, Functional gets it and
Space gets the runner-up, so Space doesn't always have more clear floor than
Functional. The benchmark checks Space has at least as much clear floor in at
least half the rooms. Choosing all three jointly was tried; it made the options
harder to explain ("why isn't the Space option the one with most space?"), so
it was dropped.

Each option shows its profile, its summary, and every rule's score with its
sentence (Layout options screen and option review).

## Smallest change first

To put **one new piece** somewhere specific (the assistant's
`place_new_furniture` tool), `place_new_item()` tries, in order:

1. a spot where **nothing else moves**;
2. a spot where **one** piece in the way moves;
3. a spot where **two** pieces in the way move;
4. only if allowed, a **whole new arrangement**, which is marked disruptive.

Spots come from the relation: `in_front_of`, `beside`, `opposite` a target piece,
`against_wall` a numbered wall, or `anywhere`. For "in front of", spots facing the
target are preferred, and tall pieces must have their back to a wall. The target
itself, locked pieces, rugs and fixed obstacles never move. Pieces that make way
try their own wall and free-floor positions, nearest first; among working answers
the smallest movement cost wins.

A plan is accepted only if the engine reports **no conflict the room didn't
already have** and none involving the new piece. A new piece with no stated
access gets a typical amount (wardrobe 60 cm in front, desk 70 cm, storage 50 cm,
bed 50 cm on three sides, sofa 40 cm), and the reply shows it.

When nothing works the answer is no, with measurements, for example:

> The clear space in front of Double bed is 90 cm deep; Wardrobe needs 65 cm plus
> 60 cm to open it (125 cm), and moving up to two other pieces didn't make room.

plus, when there is one, a place it *would* fit with nothing moved.

Budget: at most 400 engine checks and 6 seconds per request; a search that hits
the budget reports what it found, so "not found" is never claimed as "impossible".

## Disruptive suggestions

A suggestion that moves **three or more pieces already in the room** is
disruptive. This is computed by the server from the stored operations, never from
the assistant's description:

* `ProposalDetail.disruptive` tells the review screen, which shows a warning and
  an "I want my room rearranged" checkbox;
* `POST …/apply` refuses it with `409 is_disruptive` unless the request carries
  `accept_disruptive: true` (a strict boolean, like `accept_conflicts`);
* generated layouts go through the same review, so they need the same yes.

The review also shows the design scores before and after (Balanced weights), the
rules whose score changed, a Before/After switch for the plan and 3D, and, for the
assistant's suggestions, **Refine with the assistant**, which puts
`About "<title>": ` in the assistant's box.

## The assistant (prompt v3, tools v3)

* New `place_new_furniture` tool, described above.
* `arrange_furniture` now takes `profile` (functional, space, balanced) instead of
  an option number, and a required `reason`.
* Every place/arrange reply includes `disruptive`, `pieces_moved`, the design total
  before and after, and the rules that changed.
* The prompt asks for the smallest change, to use `place_new_furniture` when the
  person says where a piece should go, to explain a measured no, and to say plainly
  when a draft rearranges the room.

Scripted scenarios in `evals/scenarios.py` (run in CI with no model):
`wardrobe-in-front-of-bed` (adds the brief's 160 × 65 × 240 cm wardrobe, moves
nothing), `wardrobe-does-not-fit` (no suggestion; the measured reason), and
`rearrange-for-space` (must be flagged disruptive). These prove the scenarios can
be satisfied; they say nothing about how well a model does. A live run against a
model is within the approved $2 monthly cap but was not needed to test this.

## The benchmark

`evals/layout_bench/rooms.py` holds the seven rooms from the brief, each with
checks beyond "nothing collides":

| Room | Functional option must |
|---|---|
| Small bedroom with bedside tables | headboard on a wall; tables beside the head |
| Bedroom with wardrobe and desk | headboard on a wall; chair at the desk; tall pieces on walls |
| Living room with TV and dining area | coffee table 30–55 cm from the sofa; sofa faces TV; chairs at the table |
| Irregular room with an alcove | headboard on a wall; tall pieces on walls |
| Compact home office | chair at the desk; bookcase on a wall |
| Bedroom with a radiator and a column | headboard on a wall |
| Room where the furniture cannot fit | offer nothing, and say why |

For every solvable room, every option passes the engine, the profiles come out as
Functional, Space, Balanced, each is the best of the remaining ones by its own
weights, and every score carries its sentence.

**Known limitation:** an access zone covers a whole side of a piece, so bedside
tables on both sides of a bed block its side access. The small-bedroom benchmark
lets that bed also be reached from its foot. Partial-side access zones would fix
this properly; that is an engine change, left for later.
