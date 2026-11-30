"""Decide whether the assistant may run at all. Anything unclear means no."""

import os

from roomfit.agent.anthropic_provider import OFFICIAL_BASE_URL, AnthropicProvider
from roomfit.agent.pricing import PRICES
from roomfit.agent.provider import ModelProvider
from roomfit.config import Settings


def why_disabled(settings: Settings) -> str | None:
    """For the server log. Users are only told that the assistant is not enabled."""
    if settings.llm_provider == "disabled":
        return "ROOMFIT_LLM_PROVIDER is not set."
    if not settings.llm_api_key.get_secret_value():
        return "ROOMFIT_LLM_API_KEY is not set."
    if settings.llm_monthly_cost_cap_usd <= 0:
        return "ROOMFIT_LLM_MONTHLY_COST_CAP_USD must be above zero."
    if settings.llm_user_daily_cost_cap_usd <= 0 or settings.llm_user_daily_runs <= 0:
        return "The per-user daily limits must be above zero."
    if settings.llm_model not in PRICES:
        return f"No price is known for model {settings.llm_model!r}."
    if settings.llm_base_url and settings.env != "test":
        return "ROOMFIT_LLM_BASE_URL is only for the test environment."
    if os.environ.get("ANTHROPIC_CUSTOM_HEADERS"):
        # The SDK adds these to every request, even with an explicit key.
        return "ANTHROPIC_CUSTOM_HEADERS is set on this machine; unset it."
    return None


def build_provider(settings: Settings) -> ModelProvider | None:
    if why_disabled(settings) is not None:
        return None
    return AnthropicProvider(
        api_key=settings.llm_api_key.get_secret_value(),
        model=settings.llm_model,
        effort=settings.llm_effort,
        max_output_tokens=settings.llm_max_output_tokens,
        base_url=settings.llm_base_url or OFFICIAL_BASE_URL,
    )
