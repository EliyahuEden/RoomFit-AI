"""Every way an agent run can end, using the real provider against the stub API."""

from collections.abc import Callable
from dataclasses import dataclass, field

import httpx2
import pytest

from roomfit.agent.loop import BudgetRefused, Limits, RunResult, RunStatus, run_agent
from roomfit.agent.provider import Usage
from roomfit.agent.tools import ToolOutcome
from tests.agent.stub_api import StubAPI, calls, says, submit, tool_use
from tests.agent.test_tools import base_scene, session

MOVE = tool_use("move_furniture", {"item": "f2", "x_mm": 3000, "y_mm": 400})
GOOD_RUN = [calls(tool_use("get_room_scene")), calls(MOVE), calls(submit("Move desk", ("f2", "r")))]


@dataclass
class Recorder:
    reservations: list[int] = field(default_factory=list)
    settled: list[tuple[str, bool, Usage | None]] = field(default_factory=list)
    tools: list[tuple[str, bool]] = field(default_factory=list)
    allow: int = 100
    cancel_when: Callable[["Recorder"], bool] = lambda _: False

    def reserve(self, input_token_bound: int) -> object:
        if len(self.reservations) >= self.allow:
            raise BudgetRefused("monthly")
        self.reservations.append(input_token_bound)
        return len(self.reservations)

    def settle(self, reservation: object, **info: object) -> None:
        self.settled.append(
            (info["outcome"], info["may_have_been_billed"], info["usage"])  # type: ignore[arg-type]
        )

    def tool(self, sequence: int, name: str, outcome: ToolOutcome, latency_ms: int) -> None:
        self.tools.append((name, outcome.ok))

    def cancelled(self) -> bool:
        return self.cancel_when(self)


def run(
    turns: list, recorder: Recorder | None = None, **limits: object
) -> tuple[RunResult, StubAPI, Recorder]:
    stub, recorder = StubAPI(list(turns)), recorder or Recorder()
    result = run_agent(
        stub.provider(),
        session(),
        "Move the desk",
        Limits(**limits),
        recorder,  # type: ignore[arg-type]
    )
    # Every reservation is settled, however the run ended.
    assert len(recorder.settled) == len(recorder.reservations) == result.model_calls
    return result, stub, recorder


def test_a_good_run_returns_a_submission_and_changes_nothing() -> None:
    result, stub, recorder = run(GOOD_RUN)

    assert result.status is RunStatus.PROPOSED
    assert result.submission is not None and result.submission.title == "Move desk"
    assert result.model_calls == 3 and result.tool_calls == 3
    assert result.usage == Usage(3000, 600)
    assert [name for name, _ in recorder.tools] == [
        "get_room_scene",
        "move_furniture",
        "submit_proposal",
    ]
    results = stub.requests[1]["messages"][-1]["content"]
    assert results[0]["type"] == "tool_result" and results[0]["is_error"] is False
    assert base_scene() == session().base


def test_finishing_without_submitting_makes_no_proposal() -> None:
    result, _, _ = run([calls(MOVE), says("I couldn't find a better spot.")])

    assert result.status is RunStatus.NO_PROPOSAL and result.submission is None
    assert result.reply == "I couldn't find a better spot."


def test_tool_errors_are_returned_so_the_model_can_correct_itself() -> None:
    bad = tool_use("move_furniture", {"item": "f1", "x_mm": 1, "y_mm": 1})

    result, stub, _ = run([calls(bad), *GOOD_RUN])

    assert result.status is RunStatus.PROPOSED
    [returned] = stub.requests[1]["messages"][-1]["content"]
    assert returned["is_error"] is True and "locked" in returned["content"]


def test_repeated_bad_calls_stop_the_run() -> None:
    bad = calls(tool_use("remove_furniture", {"item": "f2"}))

    result, _, _ = run([bad, bad, bad, bad])

    assert (result.status, result.failure_code) == (RunStatus.FAILED, "repeated_tool_errors")


def test_a_crashing_tool_is_contained(monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(self: object, name: str, raw: object) -> ToolOutcome:
        raise ZeroDivisionError("internal detail")

    monkeypatch.setattr("roomfit.agent.tools.CandidateSession.execute", explode)

    result, stub, _ = run([calls(tool_use("check_fit")), says("sorry")])

    assert result.status is RunStatus.NO_PROPOSAL
    [returned] = stub.requests[1]["messages"][-1]["content"]
    assert returned["is_error"] and "internal detail" not in returned["content"]


@pytest.mark.parametrize(
    ("turn", "code", "billed"),
    [
        (429, "model_rate_limited", False),
        (529, "model_overloaded", False),
        (500, "model_server_error", True),
        (401, "model_authentication", False),
        (400, "model_rejected_request", False),
        (lambda _: httpx2.Response(200, text="garbage"), "model_bad_response", True),
    ],
)
def test_model_failures_end_the_run_and_settle_the_cost(
    turn: object, code: str, billed: bool
) -> None:
    result, _, recorder = run([calls(MOVE), turn])

    assert (result.status, result.failure_code) == (RunStatus.FAILED, code)
    assert result.submission is None
    assert recorder.settled[-1][1:] == (billed, None)


def test_a_timeout_ends_the_run_and_keeps_the_reservation() -> None:
    def slow(_: dict) -> None:
        raise httpx2.ReadTimeout("slow")

    result, _, recorder = run([slow])

    assert result.failure_code == "model_timeout"
    assert recorder.settled == [("timeout", True, None)]


@pytest.mark.parametrize(
    ("turn", "code"),
    [
        (says("no", "refusal"), "refused"),
        (says("...", "pause_turn"), "unexpected_response"),
        (says("x", "model_context_window_exceeded"), "truncated"),
        (says("nothing to call", "tool_use"), "unexpected_response"),
    ],
)
def test_other_stop_reasons(turn: dict, code: str) -> None:
    result, _, _ = run([turn])

    assert result.failure_code == code


def test_a_cut_off_tool_call_is_never_executed() -> None:
    cut = {**calls(submit("half", ("f2", "r"))), "stop_reason": "max_tokens"}

    result, _, recorder = run([calls(MOVE), cut])

    assert result.failure_code == "truncated" and result.submission is None
    assert [name for name, _ in recorder.tools] == ["move_furniture"]


def test_the_model_call_limit() -> None:
    result, stub, _ = run([calls(tool_use("check_fit"))] * 3, max_model_calls=3)

    assert result.failure_code == "call_limit" and len(stub.requests) == 3


def test_the_tool_call_limit_counts_calls_within_one_reply() -> None:
    result, _, recorder = run([calls(*[tool_use("check_fit")] * 10)], max_tool_calls=4)

    assert result.failure_code == "tool_limit" and len(recorder.tools) == 4


def test_an_oversized_conversation_is_not_sent() -> None:
    result, stub, _ = run([], max_input_tokens=500)

    assert result.failure_code == "context_limit" and stub.requests == []


def test_a_refused_budget_stops_before_calling_the_model() -> None:
    result, stub, _ = run([calls(MOVE)], Recorder(allow=1))

    assert result.failure_code == "quota_monthly" and len(stub.requests) == 1


def test_the_run_deadline() -> None:
    now = [0.0]

    class SlowTools(Recorder):
        def tool(self, sequence: int, name: str, outcome: ToolOutcome, latency_ms: int) -> None:
            now[0] = 500.0  # past the deadline before the next model call

    stub = StubAPI([calls(tool_use("check_fit"))])

    result = run_agent(
        stub.provider(),
        session(),
        "x",
        Limits(run_timeout_seconds=100),
        SlowTools(),
        clock=lambda: now[0],
    )

    assert result.failure_code == "run_timeout" and len(stub.requests) == 1


@pytest.mark.parametrize(
    "when",
    [
        lambda r: True,  # before the first call
        lambda r: len(r.settled) >= 1,  # after a reply, before its tools run
        lambda r: len(r.tools) >= 3,  # just as it submits
    ],
    ids=["before", "between", "at-submit"],
)
def test_cancelling_never_produces_a_proposal(when: Callable) -> None:
    result, _, _ = run(GOOD_RUN, Recorder(cancel_when=when))

    assert result.status is RunStatus.CANCELLED and result.submission is None


def test_an_earlier_turn_counts_at_its_reported_tokens_or_bytes_whichever_is_less() -> None:
    from roomfit.agent.loop import input_token_bound

    turn = {"role": "assistant", "content": [{"type": "opaque", "data": "y" * 10_000}]}
    plain = input_token_bound("s", [], [turn])

    # System "s" (1 byte) + tools "[]" (2) + the turn at 100 * 1.25 + 200 + overhead 1000.
    assert input_token_bound("s", [], [turn], {0: 100}) == 1 + 2 + 325 + 1_000
    assert plain > 10_000
    # A turn that reported more tokens than it has bytes still counts its bytes.
    assert input_token_bound("s", [], [turn], {0: 1_000_000}) == plain
