"""Cliente del LLM detrás de una interfaz mínima (para poder usar uno falso en tests)."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable, Protocol

DEFAULT_MODEL = "claude-sonnet-5-5"


@dataclass
class TurnResult:
    blocks: list[dict]  # bloques de contenido tal como los devolvió la API (se reenvían sin editar)
    stop_reason: str
    usage: dict = field(default_factory=dict)
    model: str | None = None


class LLM(Protocol):
    def run_turn(self, *, model: str, system: list[dict], messages: list[dict], tools: list[dict], effort: str,
                 on_text: Callable[[str], None], on_tool: Callable[[str], None]) -> TurnResult: ...


class AnthropicLLM:
    """Messages API de Claude con streaming. Credenciales: ANTHROPIC_API_KEY (.env) o la sesión de `ant auth login`."""

    def __init__(self) -> None:
        import anthropic
        from .. import config

        config.load_dotenv()
        self.sdk = anthropic
        self.client = anthropic.Anthropic()

    def run_turn(self, *, model, system, messages, tools, effort, on_text, on_tool) -> TurnResult:
        with self.client.beta.messages.stream(
            model=model, max_tokens=16000, system=system, messages=messages, tools=tools,
            output_config={"effort": effort},
            cache_control={"type": "ephemeral"},  # cachea el prefijo creciente de la conversación
            betas=["server-side-fallback-2026-07-01"], fallbacks="default",  # si un clasificador rechaza, reintenta en otro modelo
        ) as stream:
            for ev in stream:
                if ev.type == "content_block_start" and ev.content_block.type == "tool_use":
                    on_tool(ev.content_block.name)
                elif ev.type == "text":
                    on_text(ev.text)
            final = stream.get_final_message()
        u = final.usage
        usage = {k: getattr(u, k, 0) or 0 for k in ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")}
        return TurnResult(blocks=[b.model_dump(mode="json", exclude_none=True) for b in final.content],
                          stop_reason=final.stop_reason or "end_turn", usage=usage, model=final.model)


def default_llm() -> LLM:
    return AnthropicLLM()
