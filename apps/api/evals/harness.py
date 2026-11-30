"""Run a scenario through the real agent loop and judge the result in code."""

import itertools
import time
from dataclasses import asdict, dataclass, field

from evals.scenarios import Scenario
from roomfit.agent.loop import BudgetRefused, Limits, RunResult, RunStatus, run_agent
from roomfit.agent.pricing import cost_microusd, worst_case_microusd
from roomfit.agent.provider import ModelProvider, Usage
from roomfit.agent.tools import CandidateSession, ToolOutcome
from roomfit.geometry import SceneDocument, validate_scene
from roomfit.geometry.report import Severity
from roomfit.proposals.compare import issue_differences, scene_changes
from roomfit.proposals.operations import apply_operations


@dataclass
class MemoryRecorder:
    """Accounting for evaluation runs, with a hard cost ceiling and no database."""

    model: str
    max_output_tokens: int
    budget_microusd: int
    spent_microusd: int = 0
    tool_errors: int = 0
    unknown_cost_calls: int = 0
    _open: dict[int, int] = field(default_factory=dict)
    _ids: itertools.count = field(default_factory=itertools.count)

    def reserve(self, input_token_bound: int) -> object:
        amount = worst_case_microusd(self.model, input_token_bound, self.max_output_tokens)
        if self.spent_microusd + sum(self._open.values()) + amount > self.budget_microusd:
            raise BudgetRefused("monthly")
        key = next(self._ids)
        self._open[key] = amount
        return key

    def settle(
        self,
        reservation: object,
        *,
        outcome: str,
        latency_ms: int,
        usage: Usage | None,
        may_have_been_billed: bool,
        request_id: str | None,
    ) -> None:
        reserved = self._open.pop(reservation)  # type: ignore[call-overload]
        if usage is not None:
            self.spent_microusd += cost_microusd(self.model, usage)
        elif may_have_been_billed:
            self.spent_microusd += reserved
            self.unknown_cost_calls += 1

    def tool(self, sequence: int, name: str, outcome: ToolOutcome, latency_ms: int) -> None:
        self.tool_errors += not outcome.ok

    def cancelled(self) -> bool:
        return False


@dataclass
class ScenarioResult:
    id: str
    passed: bool
    problems: list[str]
    status: str
    failure_code: str | None
    model_calls: int
    tool_calls: int
    tool_errors: int
    input_tokens: int
    output_tokens: int
    cost_microusd: int
    seconds: float

    def as_dict(self) -> dict:
        return asdict(self)


def judge(scenario: Scenario, base: SceneDocument, result: RunResult) -> list[str]:
    """Every broken rule. An empty list is a pass."""
    if result.status is RunStatus.FAILED:
        return [f"the run failed: {result.failure_code}"]
    if scenario.expect == "no_proposal":
        problems = []
        if result.status is not RunStatus.NO_PROPOSAL:
            problems.append("it submitted a proposal when it should have declined")
        if not result.reply.strip():
            problems.append("it declined without saying why")
        return problems
    if result.submission is None:
        return ["it did not submit a proposal"]

    candidate = apply_operations(base, result.submission.operations)
    changes = scene_changes(base, candidate)
    existing = {item.id for item in base.items}
    changed = {c.item_id for c in changes if c.item_id in existing}
    added = {c.item_id for c in changes if c.item_id not in existing}
    problems = []
    locked = {item.id for item in base.items if item.locked}
    if changed & locked:
        problems.append(f"changed locked items: {sorted(changed & locked)}")
    if scenario.may_change is not None and changed - scenario.may_change:
        problems.append(f"changed items it should not: {sorted(changed - scenario.may_change)}")
    if scenario.must_change - changed:
        problems.append(f"did not change: {sorted(scenario.must_change - changed)}")
    if len(added) > scenario.max_added:
        problems.append(f"added {len(added)} items; at most {scenario.max_added} allowed")

    before, after = validate_scene(base), validate_scene(candidate)
    introduced, _ = issue_differences(before, after)
    new_conflicts = [i.message for i in introduced if i.severity is Severity.ERROR]
    if new_conflicts:
        problems.append(f"introduced conflicts: {new_conflicts}")
    for code, item_id in scenario.must_resolve:
        if any(i.code.value == code and item_id in i.item_ids for i in after.issues):
            problems.append(f"{code} for {item_id} is not resolved")
    problems += [found for check in scenario.checks if (found := check(base, candidate))]
    return problems


def run_scenario(
    scenario: Scenario,
    provider: ModelProvider,
    limits: Limits,
    recorder: MemoryRecorder,
) -> ScenarioResult:
    base = scenario.scene()
    counter = itertools.count(1)
    session = CandidateSession(base, new_id=lambda: f"added-{next(counter)}")
    spent, errors, started = recorder.spent_microusd, recorder.tool_errors, time.monotonic()
    result = run_agent(provider, session, scenario.request, limits, recorder)
    problems = judge(scenario, base, result)
    return ScenarioResult(
        id=scenario.id,
        passed=not problems,
        problems=problems,
        status=result.status.value,
        failure_code=result.failure_code,
        model_calls=result.model_calls,
        tool_calls=result.tool_calls,
        tool_errors=recorder.tool_errors - errors,
        input_tokens=result.usage.input_tokens,
        output_tokens=result.usage.output_tokens,
        cost_microusd=recorder.spent_microusd - spent,
        seconds=round(time.monotonic() - started, 2),
    )
