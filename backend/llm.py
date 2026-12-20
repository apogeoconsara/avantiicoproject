"""LLM providers. `AnthropicLLM` is the real Claude API (key from the backend environment only).
`MockLLM` is a scripted TEST DOUBLE used by the test-suite; it is only reachable when ATLAS_LLM=mock and is always
reported as "mock · test double, not Claude". Nothing here ever reports a connection that does not exist.
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any


@dataclass
class LLMResponse:
    content: list[dict]
    stop_reason: str
    tokens_in: int
    tokens_out: int


class LLMUnavailable(RuntimeError):
    pass


def provider_name() -> str:
    """'anthropic' when a key is configured, 'mock' only when explicitly requested, otherwise 'none'."""
    if os.environ.get("ATLAS_LLM", "").lower() == "mock":
        return "mock"
    return "anthropic" if os.environ.get("ANTHROPIC_API_KEY", "").strip() else "none"


class AnthropicLLM:
    provider = "anthropic"

    def __init__(self, model: str):
        key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
        if not key:
            raise LLMUnavailable("ANTHROPIC_API_KEY is not set in the backend environment.")
        import anthropic  # imported lazily so the backend runs without the SDK in Local-only use

        self._c = anthropic.AsyncAnthropic(api_key=key, max_retries=2, timeout=90)
        self.model = model

    async def create(self, system: str, messages: list[dict], tools: list[dict], max_tokens: int = 2000) -> LLMResponse:
        import anthropic

        try:
            r = await self._c.messages.create(model=self.model, system=system, messages=messages, tools=tools, max_tokens=max_tokens)
        except anthropic.AuthenticationError:
            raise LLMUnavailable("Claude rejected the API key (authentication failed). Check ANTHROPIC_API_KEY.") from None
        except anthropic.NotFoundError:
            raise LLMUnavailable(f"Model “{self.model}” was not found for this API key. Change it in Agent Builder.") from None
        except anthropic.RateLimitError:
            raise LLMUnavailable("Claude is rate-limiting this key. Try again shortly.") from None
        except anthropic.APIConnectionError:
            raise LLMUnavailable("Could not reach the Claude API from the backend (network).") from None
        except anthropic.APIStatusError as e:
            raise LLMUnavailable(f"Claude API error {e.status_code}.") from None
        blocks: list[dict[str, Any]] = []
        for b in r.content:
            if b.type == "text":
                blocks.append({"type": "text", "text": b.text})
            elif b.type == "tool_use":
                blocks.append({"type": "tool_use", "id": b.id, "name": b.name, "input": b.input})
        return LLMResponse(blocks, r.stop_reason or "end_turn", r.usage.input_tokens, r.usage.output_tokens)


def make_llm(model: str):
    p = provider_name()
    if p == "mock":
        from .mock_llm import MockLLM
        return MockLLM(model)
    if p == "anthropic":
        return AnthropicLLM(model)
    raise LLMUnavailable("No model is connected: ANTHROPIC_API_KEY is not set in the backend environment.")
