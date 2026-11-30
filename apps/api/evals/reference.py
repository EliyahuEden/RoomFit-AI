"""Play a scenario's hand-written reference through the real provider code.

Used to test the harness and to prove each scenario can be satisfied. This is a
SCRIPT, not a model: its pass rate means nothing about assistant quality.
"""

from evals.scenarios import Scenario
from roomfit.agent.anthropic_provider import AnthropicProvider
from tests.agent.stub_api import StubAPI, calls, says, tool_use


def reference_provider(scenario: Scenario) -> AnthropicProvider:
    turns = [calls(tool_use(name, arguments)) for name, arguments in scenario.reference]
    if scenario.expect == "no_proposal":
        turns.append(says(scenario.reference_reply))
    return StubAPI(turns).provider()
