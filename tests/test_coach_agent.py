import json
from datetime import date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select

from garmin_playground.api.app import create_app
from garmin_playground.coach import agent, tools
from garmin_playground.coach.db import Conversation, Message, make_coach_engine, make_coach_sessions, migrate_coach
from garmin_playground.coach.llm import TurnResult
from garmin_playground.db import make_engine, make_session_factory
from garmin_playground.models import Activity, Base
from garmin_playground.store import Store

TODAY = date(2026, 12, 6)


class FakeLLM:
    """Responde con una secuencia de turnos guionados y registra lo que recibe."""

    def __init__(self, turns):
        self.turns, self.calls = list(turns), []

    def run_turn(self, *, model, system, messages, tools, effort, on_text, on_tool):
        self.calls.append({"model": model, "system": system, "messages": json.loads(json.dumps(messages)), "tools": tools, "effort": effort})
        t = self.turns.pop(0) if len(self.turns) > 1 else self.turns[0]
        for b in t.blocks:
            if b["type"] == "tool_use":
                on_tool(b["name"])
            if b["type"] == "text":
                on_text(b["text"])
        return t


def text_turn(text):
    return TurnResult(blocks=[{"type": "text", "text": text}], stop_reason="end_turn", usage={"input_tokens": 10, "output_tokens": 5}, model="fake")


def tool_turn(name, args, uid="toolu_1", thinking=True):
    blocks = ([{"type": "thinking", "thinking": "", "signature": "sig-abc"}] if thinking else [])
    return TurnResult(blocks=blocks + [{"type": "tool_use", "id": uid, "name": name, "input": args}], stop_reason="tool_use", model="fake")


def act(i, day, type_key="running", km=10, secs=3000, elev=100):
    return dict(id=i, name=f"A{i}", type_key=type_key, start_time=datetime.fromisoformat(f"{day}T07:00:00"), distance_m=km * 1000,
                elevation_gain_m=elev, duration_s=secs, avg_speed=km * 1000 / secs if km else None, avg_hr=150, max_hr=170, has_samples=False, has_gps=False)


@pytest.fixture
def stack(tmp_path):
    engine = make_engine("sqlite:///" + str(tmp_path / "m.db"))
    Base.metadata.create_all(engine)
    S = make_session_factory(engine)
    with S() as s:
        s.execute(insert(Activity), [act(1, "2026-12-01", km=10, secs=3000), act(2, "2026-12-03", km=5, secs=1800), act(3, "2026-12-04", "cycling", km=30, secs=3600)])
        s.commit()
    cengine = make_coach_engine("sqlite:///" + str(tmp_path / "c.db"))
    migrate_coach(cengine)
    CS = make_coach_sessions(cengine)
    with CS() as c:
        c.add(Conversation(title="Nueva conversación"))
        c.commit()
    return S, CS, tmp_path


def run(stack, llm, text="¿cómo voy?"):
    S, CS, _ = stack
    events = []
    agent.run_chat(llm, S, CS, 1, text, events.append, today=TODAY)
    return events


def test_tool_loop_persists_and_resends_history_unedited(stack):
    llm = FakeLLM([tool_turn("get_period_summary", {"group": "running", "date_from": "2026-12-01", "date_to": "2026-12-06"}), text_turn("Llevas 15 km.")])
    events = run(stack, llm)
    assert [e["type"] for e in events] == ["tool", "tool", "text", "done"]
    assert events[0] == {"type": "tool", "name": "get_period_summary", "status": "start"} and events[1]["status"] == "done"
    # el 2.º turno recibe: usuario → assistant(thinking+tool_use) INTACTO → usuario(tool_result con datos reales)
    second = llm.calls[1]["messages"]
    assert [m["role"] for m in second] == ["user", "assistant", "user"]
    assert second[1]["content"][0] == {"type": "thinking", "thinking": "", "signature": "sig-abc"}  # el thinking vuelve sin tocar
    result = json.loads(second[2]["content"][0]["content"])
    assert second[2]["content"][0]["tool_use_id"] == "toolu_1" and result["km"] == 15.0 and result["sessions"] == 2  # solo running
    assert llm.calls[0]["effort"] == "medium" and llm.calls[0]["tools"] == tools.TOOLS and "Hoy es" not in llm.calls[0]["system"][0]["text"]  # el prompt no lleva fecha (ver test del prefijo)
    assert llm.calls[0]["messages"][0]["content"][-1] == {"type": "text", "text": "[fecha de hoy: domingo 2026-12-06]"}
    # persistido: user, assistant, user(tool_result), assistant
    _, CS, _ = stack
    with CS() as c:
        msgs = c.scalars(select(Message).order_by(Message.id)).all()
        assert [m.role for m in msgs] == ["user", "assistant", "user", "assistant"]
        assert c.get(Conversation, 1).title == "¿cómo voy?"


def test_second_message_replays_whole_conversation(stack):
    run(stack, FakeLLM([text_turn("Hola")]), "primero")
    llm2 = FakeLLM([text_turn("ok")])
    run(stack, llm2, "segundo")
    assert [m["role"] for m in llm2.calls[0]["messages"]] == ["user", "assistant", "user"]
    assert llm2.calls[0]["messages"][0]["content"][0]["text"] == "primero"


def test_tool_errors_become_error_results(stack):
    llm = FakeLLM([tool_turn("pace_to_zone", {"pace": "rapidito"}, thinking=False), tool_turn("nope", {}, "toolu_2", thinking=False), text_turn("listo")])
    events = run(stack, llm)
    assert [e["status"] for e in events if e["type"] == "tool" and e["status"] != "start"] == ["error", "error"]
    res = llm.calls[1]["messages"][-1]["content"][0]
    assert res["is_error"] is True and "ritmo inválido" in res["content"]


def test_iteration_cap(stack):
    events = run(stack, FakeLLM([tool_turn("get_profile", {}, thinking=False)]))  # pide herramientas para siempre
    assert sum(1 for e in events if e["type"] == "tool" and e["status"] == "start") == agent.MAX_ITERATIONS
    assert any("demasiadas consultas" in e.get("delta", "") for e in events) and events[-1]["type"] == "done"


def test_refusal_and_unknown_conversation(stack):
    S, CS, _ = stack
    events = run(stack, FakeLLM([TurnResult(blocks=[{"type": "text", "text": ""}], stop_reason="refusal")]))
    assert any(e["type"] == "error" for e in events)
    out = []
    agent.run_chat(FakeLLM([text_turn("x")]), S, CS, 99, "hola", out.append, today=TODAY)
    assert out == [{"type": "error", "message": "conversación no encontrada"}]


def test_repair_dangling_tool_use():
    msgs = [{"role": "user", "content": [{"type": "text", "text": "a"}]},
            {"role": "assistant", "content": [{"type": "tool_use", "id": "t9", "name": "get_profile", "input": {}}]}]
    fixed = agent.repair_history(msgs)
    assert fixed[-1]["role"] == "user" and fixed[-1]["content"][0]["tool_use_id"] == "t9" and fixed[-1]["content"][0]["is_error"]
    assert agent.repair_history(msgs[:1]) == msgs[:1]


def test_tools_activities_and_limits(stack):
    S, CS, _ = stack
    with S() as db, CS() as cdb:
        ctx = tools.ToolCtx(db, cdb, TODAY)
        r = tools.execute("get_activities", {"group": "cycling"}, ctx)
        assert r["count"] == 1 and r["activities"][0]["km"] == 30.0
        r = tools.execute("get_activities", {"type": "running", "limit": 1}, ctx)
        assert r["activities"][0]["date"] == "2026-12-03" and r["activities"][0]["pace_min_km"] == "6:00"
        assert tools.execute("get_activities", {"group": "xxx"}, ctx)["error"].startswith("grupo desconocido")
        assert tools.execute("get_period_summary", {"date_from": "mal"}, ctx)["error"].startswith("argumentos inválidos")
        assert tools.execute("get_profile", {}, ctx) == {"empty": True}
        big = tools.to_result_text({"x": "a" * 50000})
        assert len(big) < tools.MAX_RESULT_CHARS + 200 and "truncado" in big


@pytest.fixture
def client(stack):
    S, CS, tmp = stack
    holder = {"llm": FakeLLM([text_turn("Respuesta final")]), "fail": False}

    def factory():
        if holder["fail"]:
            raise RuntimeError("sin credenciales")
        return holder["llm"]

    return TestClient(create_app(S, Store(tmp), coach_sessions=CS, llm_factory=factory)), holder


def test_api_conversations_crud_and_chat_stream(client):
    c, holder = client
    cid = c.post("/api/coach/conversations").json()["id"]
    assert c.get("/api/coach/conversations").json()[0]["id"] == cid
    with c.stream("POST", f"/api/coach/conversations/{cid}/chat", json={"message": "hola coach"}) as r:
        assert r.headers["content-type"].startswith("text/event-stream")
        events = [json.loads(line[6:]) for line in r.iter_lines() if line.startswith("data: ")]
    assert events[0] == {"type": "text", "delta": "Respuesta final"} and events[-1] == {"type": "done"}
    data = c.get(f"/api/coach/conversations/{cid}/messages").json()
    assert data["running"] is False
    assert [(m["role"], m["text"]) for m in data["messages"]] == [("user", "hola coach"), ("assistant", "Respuesta final")]
    assert c.get("/api/coach/conversations").json()[0]["title"] == "hola coach"
    assert c.patch(f"/api/coach/conversations/{cid}", json={"title": "Plan Ultravolcanes"}).json()["title"] == "Plan Ultravolcanes"
    assert c.delete(f"/api/coach/conversations/{cid}").status_code == 204
    assert c.get(f"/api/coach/conversations/{cid}/messages").status_code == 404


def test_api_merges_tool_loop_into_one_assistant_message(client):
    c, holder = client
    holder["llm"] = FakeLLM([tool_turn("get_profile", {}), text_turn("Perfil vacío.")])
    cid = c.post("/api/coach/conversations").json()["id"]
    with c.stream("POST", f"/api/coach/conversations/{cid}/chat", json={"message": "mi perfil"}) as r:
        list(r.iter_lines())
    msgs = c.get(f"/api/coach/conversations/{cid}/messages").json()["messages"]
    assert [m["role"] for m in msgs] == ["user", "assistant"]  # los tool_result no se muestran y el bucle es UNA respuesta
    assert msgs[1]["text"] == "Perfil vacío." and msgs[1]["tools"] == ["get_profile"]


def test_api_without_credentials_is_503_not_a_crash(client):
    c, holder = client
    holder["fail"] = True
    cid = c.post("/api/coach/conversations").json()["id"]
    r = c.post(f"/api/coach/conversations/{cid}/chat", json={"message": "hola"})
    assert r.status_code == 503 and "ANTHROPIC_API_KEY" in r.json()["detail"]
    assert c.post(f"/api/coach/conversations/{cid}/chat", json={"message": ""}).status_code == 422
    assert c.post("/api/coach/conversations/999/chat", json={"message": "x"}).status_code == 404


def test_prefix_is_stable_across_days_so_thinking_signatures_stay_valid(stack):
    """Regresión: el prompt llevaba la fecha y al cambiar el día la API rechazaba el historial ('signature … bound to a different conversation')."""
    S, CS, _ = stack
    day1 = FakeLLM([tool_turn("get_profile", {}), text_turn("uno")])
    agent.run_chat(day1, S, CS, 1, "primero", [].append, today=date(2026, 12, 6))
    day2 = FakeLLM([text_turn("dos")])
    agent.run_chat(day2, S, CS, 1, "segundo", [].append, today=date(2026, 12, 7))
    assert day2.calls[0]["system"] == day1.calls[0]["system"]  # mismo system
    assert day2.calls[0]["tools"] == day1.calls[0]["tools"]  # mismas herramientas
    sent_on_day1 = day1.calls[1]["messages"] + [{"role": "assistant", "content": [{"type": "text", "text": "uno"}]}]  # lo que ya se envió + la respuesta
    assert day2.calls[0]["messages"][: len(sent_on_day1)] == sent_on_day1  # el historial solo CRECE: nada anterior cambió
    assert day2.calls[0]["messages"][-1]["content"][-1]["text"] == "[fecha de hoy: lunes 2026-12-07]"  # la fecha nueva va al final


def test_display_hides_date_marker(client):
    c, holder = client
    cid = c.post("/api/coach/conversations").json()["id"]
    with c.stream("POST", f"/api/coach/conversations/{cid}/chat", json={"message": "hola"}) as r:
        list(r.iter_lines())
    msgs = c.get(f"/api/coach/conversations/{cid}/messages").json()["messages"]
    assert msgs[0]["text"] == "hola" and "fecha de hoy" not in json.dumps(msgs)


def test_anthropic_request_opts_into_drop_block():
    """La petición real lleva drop_block + su header beta (si no, un cambio de prefijo rompería la conversación)."""
    from types import SimpleNamespace as NS
    from garmin_playground.coach.llm import AnthropicLLM

    seen = {}

    class Stream:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def __iter__(self): return iter([])
        def get_final_message(self):
            blk = NS(model_dump=lambda **k: {"type": "text", "text": "ok"})
            return NS(content=[blk], stop_reason="end_turn", model="m", usage=NS(input_tokens=1, output_tokens=2, cache_read_input_tokens=0, cache_creation_input_tokens=0),
                      input_transformations=[NS(type="thinking_dropped"), NS(type="otro")])

    llm = AnthropicLLM.__new__(AnthropicLLM)
    llm.client = NS(beta=NS(messages=NS(stream=lambda **kw: seen.update(kw) or Stream())))
    out = llm.run_turn(model="claude-sonnet-5-5", system=[], messages=[], tools=[], effort="medium", on_text=lambda t: None, on_tool=lambda n: None)
    assert seen["thinking"] == {"type": "adaptive", "block_binding": {"prefix_mismatch_behavior": "drop_block"}}
    assert "thinking-binding-controls-2026-08-01" in seen["betas"] and seen["fallbacks"] == "default"
    assert out.usage["thinking_dropped"] == 1 and out.blocks == [{"type": "text", "text": "ok"}]
