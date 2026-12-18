import asyncio
import json
import re
import time
import uuid
from collections.abc import Iterator
from pathlib import Path

import jwt
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError

from app.agent.session import whole_turns
from app.core import security
from app.core.config import get_settings
from app.core.db import get_db
from app.main import app
from app.models import Conversation
from app.schemas.agent import ChatRequest
from app.schemas.program import ProgramCreate, ProgramUpdate
from tests.conftest import auth_header


def test_health(client: TestClient) -> None:
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_programs_require_auth(client: TestClient) -> None:
    some = "/api/v1/programs/00000000-0000-0000-0000-000000000000"
    assert client.get("/api/v1/programs").status_code == 401
    assert client.post("/api/v1/programs", json={"title": "Άσκηση"}).status_code == 401
    assert client.get(some).status_code == 401
    assert client.patch(some, json={"code": ""}).status_code == 401
    assert client.delete(some).status_code == 401


def test_programs_without_a_database_are_503(client: TestClient) -> None:
    res = client.get("/api/v1/programs", headers=auth_header())
    assert res.status_code == 503


def test_a_saved_program_is_glossa_or_pseudocode() -> None:
    assert ProgramCreate(title="Άσκηση").language == "glossa"
    assert ProgramCreate(title="Άσκηση", language="pseudocode").language == "pseudocode"
    with pytest.raises(ValidationError):
        ProgramCreate(title="Άσκηση", language="python")  # type: ignore[arg-type]
    with pytest.raises(ValidationError):
        ProgramCreate(title="")


def test_stored_text_rejects_nul() -> None:
    # Postgres text can't hold NUL: a 422, not an unhandled DataError at the insert.
    with pytest.raises(ValidationError):
        ProgramCreate(title="Άσκηση", code="ΓΡΑΨΕ 1\x00")
    with pytest.raises(ValidationError):
        ProgramUpdate(title="\x00")
    with pytest.raises(ValidationError):
        ChatRequest(message="Γεια\x00", code="")


@pytest.mark.parametrize("body", ['{"code": "\\ud83d"}', '{"code": NaN}', '{"code": '])
def test_a_body_that_cannot_be_echoed_is_a_422_with_cors(client: TestClient, body: str) -> None:
    origin = get_settings().cors_origins[0]
    res = client.post(
        "/api/v1/check",
        content=body,
        headers={"Content-Type": "application/json", "Origin": origin},
    )
    assert res.status_code == 422
    assert res.headers["access-control-allow-origin"] == origin
    assert set(res.json()["detail"][0]) == {"type", "loc", "msg"}


def test_an_exhausted_pool_is_a_503(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    async def exhausted():
        raise PoolTimeoutError("QueuePool limit reached")
        yield

    monkeypatch.setitem(app.dependency_overrides, get_db, exhausted)
    res = client.get("/api/v1/programs", headers=auth_header())
    assert res.status_code == 503


def test_unreachable_signing_keys_are_not_an_invalid_token(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def unreachable(_: str) -> dict:
        raise jwt.PyJWKClientConnectionError("down")

    monkeypatch.setattr(security, "_decode", unreachable)
    assert client.get("/api/v1/programs", headers=auth_header()).status_code == 503


def test_the_history_sent_starts_at_a_students_message() -> None:
    call, output = {"type": "function_call"}, {"type": "function_call_output"}
    user, reply = {"role": "user", "content": "x"}, {"type": "message", "role": "assistant"}
    assert whole_turns([call, output, reply, user, reply, user]) == [user, reply, user]  # type: ignore[list-item]
    assert whole_turns([call, output]) == []  # type: ignore[list-item]


def test_agent_requires_auth(client: TestClient) -> None:
    res = client.post("/api/v1/agent/chat", json={"message": "Γεια", "code": ""})
    assert res.status_code == 401


def test_agent_unconfigured_is_503(client: TestClient) -> None:
    res = client.post(
        "/api/v1/agent/chat", json={"message": "Γεια", "code": ""}, headers=auth_header()
    )
    assert res.status_code == 503
    assert res.json()["detail"] == "Agent is not configured"


def test_run_rejects_oversized_source(client: TestClient) -> None:
    res = client.post("/api/v1/run", json={"code": "Α" * 50_001})
    assert res.status_code == 422


def test_check_valid_program(client: TestClient) -> None:
    res = client.post("/api/v1/check", json={"code": "ΠΡΟΓΡΑΜΜΑ Α\nΑΡΧΗ\nΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ"})
    assert res.status_code == 200
    assert res.json() == {"error": None}


def test_flowchart_of_a_valid_program(client: TestClient) -> None:
    code = "ΠΡΟΓΡΑΜΜΑ Α\nΜΕΤΑΒΛΗΤΕΣ\nΑΚΕΡΑΙΕΣ: x\nΑΡΧΗ\nΔΙΑΒΑΣΕ x\nΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ"
    res = client.post("/api/v1/flowchart", json={"code": code})
    assert res.status_code == 200
    body = res.json()
    assert body["error"] is None
    assert body["flowchart"]["units"][0]["title"] == "ΠΡΟΓΡΑΜΜΑ Α"
    assert body["flowchart"]["units"][0]["body"][0] == {
        "kind": "io",
        "text": ["ΔΙΑΒΑΣΕ x"],
        "lines": [5],
        "body": [],
        "otherwise": None,
        "cases": [],
    }


def test_flowchart_of_a_program_with_an_error(client: TestClient) -> None:
    res = client.post("/api/v1/flowchart", json={"code": "ΠΡΟΓΡΑΜΜΑ Α\nΑΡΧΗ\nΓΡΑΨΕ y"})
    assert res.json()["flowchart"] is None
    assert res.json()["error"]["kind"] == "syntax"


def test_flowchart_as_deep_as_allowed_serializes(client: TestClient) -> None:
    from app.glossa.flowchart import MAX_NESTING

    depth = MAX_NESTING - 1
    body = "ΑΝ x > 0 ΤΟΤΕ\n" * depth + "x <- 1\n" + "ΤΕΛΟΣ_ΑΝ\n" * depth
    code = f"ΠΡΟΓΡΑΜΜΑ Α\nΜΕΤΑΒΛΗΤΕΣ\nΑΚΕΡΑΙΕΣ: x\nΑΡΧΗ\n{body}ΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ"
    res = client.post("/api/v1/flowchart", json={"code": code})
    assert res.status_code == 200
    assert res.json()["error"] is None
    too_deep = code.replace("ΑΡΧΗ\n", "ΑΡΧΗ\nΑΝ x > 0 ΤΟΤΕ\n").replace(
        "ΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ", "ΤΕΛΟΣ_ΑΝ\nΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ"
    )
    assert client.post("/api/v1/flowchart", json={"code": too_deep}).json()["flowchart"] is None


def test_check_reports_first_error_with_position(client: TestClient) -> None:
    res = client.post(
        "/api/v1/check", json={"code": "ΠΡΟΓΡΑΜΜΑ Α\nΑΡΧΗ\n  ΓΡΑΨΕ y\nΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ"}
    )
    assert res.json()["error"] == {
        "kind": "syntax",
        "message": "Η μεταβλητή y δεν έχει δηλωθεί.",
        "line": 3,
        "column": 9,
        "end_column": 10,
    }


def test_run_returns_syntax_errors(client: TestClient) -> None:
    res = client.post(
        "/api/v1/run", json={"code": "ΠΡΟΓΡΑΜΜΑ Α\nΑΡΧΗ\n  x = 1\nΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ"}
    )
    assert res.status_code == 200
    assert res.json()["status"] == "error"


def test_run_runs_a_program_and_asks_for_input(client: TestClient) -> None:
    code = (
        "ΠΡΟΓΡΑΜΜΑ Α\nΜΕΤΑΒΛΗΤΕΣ\n  ΑΚΕΡΑΙΕΣ: x\nΑΡΧΗ\n"
        "  ΓΡΑΨΕ 'Δώσε αριθμό: '\n  ΔΙΑΒΑΣΕ x\n  ΓΡΑΨΕ x * x\nΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ"
    )
    first = client.post("/api/v1/run", json={"code": code})
    assert first.status_code == 200
    assert first.json()["status"] == "needs_input"
    assert first.json()["output"] == ["Δώσε αριθμό:"]

    done = client.post("/api/v1/run", json={"code": code, "inputs": ["7"], "trace": True})
    body = done.json()
    assert body["status"] == "ok"
    assert body["output"] == ["Δώσε αριθμό:", "49"]
    assert [step["line"] for step in body["trace"]] == [5, 6, 7]


async def free_plan(*_):
    from app.core.plans import get_plan

    return get_plan("free")


def test_agent_refuses_an_effort_beyond_the_plan(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.api.v1.endpoints import agent
    from app.core.config import get_settings
    from app.core.db import get_db

    async def no_db():
        yield None

    async def migrated(*_):
        return True

    monkeypatch.setattr(get_settings(), "openai_api_key", "sk-test")
    monkeypatch.setattr(agent, "has_migration", migrated)
    monkeypatch.setattr(agent, "plan_for", free_plan)
    monkeypatch.setitem(client.app.dependency_overrides, get_db, no_db)
    body = {"message": "Γεια", "code": "", "effort": "high"}
    res = client.post("/api/v1/agent/chat", json=body, headers=auth_header())
    assert res.status_code == 403  # high is Diamond's


def test_agent_refuses_past_the_daily_limit(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.api.v1.endpoints import agent
    from app.core.config import get_settings
    from app.core.db import get_db

    async def no_db():  # the checks before the limit are patched out
        yield None

    async def migrated(*_):
        return True

    async def over_limit(*_):
        return None

    monkeypatch.setattr(get_settings(), "openai_api_key", "sk-test")
    monkeypatch.setattr(agent, "has_migration", migrated)
    monkeypatch.setattr(agent, "reserve_message", over_limit)
    monkeypatch.setattr(agent, "plan_for", free_plan)
    monkeypatch.setitem(client.app.dependency_overrides, get_db, no_db)
    res = client.post(
        "/api/v1/agent/chat", json={"message": "Γεια", "code": ""}, headers=auth_header()
    )
    assert res.status_code == 429
    assert res.json()["detail"] == "Daily agent limit reached"


def test_agent_needs_its_migration(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.api.v1.endpoints import agent
    from app.core.config import get_settings
    from app.core.db import get_db

    async def no_db():
        yield None

    async def not_migrated(*_):
        return False

    monkeypatch.setattr(get_settings(), "openai_api_key", "sk-test")
    monkeypatch.setattr(agent, "has_migration", not_migrated)
    monkeypatch.setitem(client.app.dependency_overrides, get_db, no_db)
    res = client.post(
        "/api/v1/agent/chat", json={"message": "Γεια", "code": ""}, headers=auth_header()
    )
    assert res.status_code == 503


@pytest.mark.parametrize(
    ("stored", "restarts"), [("other-model", True), (None, False), ("same", False)]
)
def test_agent_starts_a_new_conversation_when_the_model_changed(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, stored: str | None, restarts: bool
) -> None:
    """The plan changed while the IDE stayed open: the new model may not read the old
    one's encrypted reasoning. A conversation from before 0010 (no model) carries on."""
    from app.api.v1.endpoints import agent
    from app.core.config import get_settings
    from app.core.db import get_db
    from app.core.plans import get_plan

    plan = get_plan("free")
    old = Conversation(id=uuid.uuid4(), user_id=uuid.uuid4(), title="Γεια")
    old.model = plan.model if stored == "same" else stored

    class Db:
        added: list[object] = []

        async def scalar(self, *_):
            return old

        def add(self, obj):
            self.added.append(obj)

        async def commit(self):
            pass

    db = Db()

    async def use_db():
        yield db

    async def migrated(*_):
        return True

    async def charged(*_):
        return 1_000

    async def plan_for(*_):
        return plan

    streamed: list[object] = []

    async def stream_reply(conversation_id, *_, **__):
        streamed.append(conversation_id)
        yield "event: done\ndata: {}\n\n"

    monkeypatch.setattr(get_settings(), "openai_api_key", "sk-test")
    monkeypatch.setattr(agent, "has_migration", migrated)
    monkeypatch.setattr(agent, "plan_for", plan_for)
    monkeypatch.setattr(agent, "reserve_message", charged)
    monkeypatch.setattr(agent, "stream_reply", stream_reply)
    monkeypatch.setattr(agent, "conversation_session", lambda _: None)
    monkeypatch.setitem(client.app.dependency_overrides, get_db, use_db)
    body = {"conversation_id": str(old.id), "message": "Συνέχεια", "code": ""}
    assert client.post("/api/v1/agent/chat", json=body, headers=auth_header()).status_code == 200
    if restarts:
        [new] = db.added
        assert isinstance(new, Conversation) and new.model == plan.model
        assert new.title == "Συνέχεια"
        assert streamed == [new.id]
    else:
        assert db.added == []
        assert streamed == [old.id]


def test_negative_daily_limit_is_refused() -> None:
    from pydantic import ValidationError

    from app.core.config import Settings

    with pytest.raises(ValidationError):
        Settings(agent_daily_tokens=-1)


def test_agent_usage_requires_auth(client: TestClient) -> None:
    assert client.get("/api/v1/agent/usage").status_code == 401


def test_agent_usage_reports_today_and_the_limit(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from datetime import UTC, datetime

    from app.api.v1.endpoints import agent
    from app.core.db import get_db

    async def no_db():
        yield None

    async def migrated(*_):
        return True

    async def today(*_):
        return 3_500, 2, datetime(2026, 10, 25, 22, tzinfo=UTC)

    monkeypatch.setattr(agent, "plan_for", free_plan)

    monkeypatch.setattr(agent, "has_migration", migrated)
    monkeypatch.setattr(agent, "read_usage", today)
    monkeypatch.setitem(client.app.dependency_overrides, get_db, no_db)
    res = client.get("/api/v1/agent/usage", headers=auth_header())
    assert res.status_code == 200
    body = res.json()
    assert body["tokens"] == 3_500 and body["messages"] == 2
    assert body["limit"] == 30_000
    assert body["resets_at"].startswith("2026-10-25T22:00:00")


def test_run_and_check_take_the_language(client: TestClient) -> None:
    algorithm = "Αλγόριθμος Α\nΔεδομένα // x //\ny ← 2 * x\nΑποτελέσματα // y //\nΤέλος Α"
    response = client.post(
        "/api/v1/run", json={"code": algorithm, "inputs": ["4"], "language": "pseudocode"}
    )
    assert response.status_code == 200
    assert response.json()["output"] == ["8"]
    check = client.post("/api/v1/check", json={"code": algorithm, "language": "pseudocode"})
    assert check.json() == {"error": None}
    as_program = client.post("/api/v1/check", json={"code": algorithm})
    assert "«Αλγόριθμος»" in as_program.json()["error"]["message"]


def test_health_checks_are_not_traced() -> None:
    from app.main import CHECK_RATE, TRACES_RATE, sample_traces

    # The path Render pings, read from render.yaml so the two can't drift apart.
    blueprint = (Path(__file__).parents[2] / "render.yaml").read_text()
    health = re.search(r"healthCheckPath:\s*(\S+)", blueprint)
    assert health is not None
    assert sample_traces({"asgi_scope": {"path": health.group(1)}}) == 0.0  # type: ignore[typeddict-item]
    assert sample_traces({"asgi_scope": {"path": "/api/v1/run"}}) == TRACES_RATE  # type: ignore[typeddict-item]
    # The browser's decision wins, so a trace isn't cut in half.
    assert sample_traces({"parent_sampled": False}) == 0.0  # type: ignore[typeddict-item]
    # Except for /check, sent after every pause in typing: a sampled page doesn't trace them all.
    check = {"asgi_scope": {"path": "/api/v1/check"}, "parent_sampled": True}
    assert sample_traces(check) == CHECK_RATE  # type: ignore[arg-type]


def test_an_oversized_body_is_refused_before_it_is_read(client: TestClient) -> None:
    from app.core.body_limit import MAX_BODY_BYTES

    res = client.post(
        "/api/v1/run",
        content=b"{}",
        headers={"content-type": "application/json", "content-length": str(MAX_BODY_BYTES + 1)},
    )
    assert res.status_code == 413


def test_a_chunked_body_is_counted_as_it_arrives(client: TestClient) -> None:
    from app.core.body_limit import MAX_BODY_BYTES

    def chunks() -> Iterator[bytes]:  # no Content-Length: sent chunked
        yield b'{"code": "'
        for _ in range(MAX_BODY_BYTES // 65_536 + 1):
            yield b"a" * 65_536
        yield b'"}'

    res = client.post("/api/v1/run", content=chunks(), headers={"content-type": "application/json"})
    assert res.status_code == 413


def test_a_busy_interpreter_answers_503(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core import interpreter_pool
    from app.core.config import get_settings

    settings = get_settings()
    full = settings.run_workers + settings.run_queue
    monkeypatch.setattr(interpreter_pool._runs, "admitted", full)
    res = client.post("/api/v1/run", json={"code": ""})
    assert res.status_code == 503
    assert res.headers["retry-after"] == "2"
    # Runs holding every thread leave the editor's error marks alone.
    assert client.post("/api/v1/check", json={"code": ""}).status_code == 200
    monkeypatch.setattr(interpreter_pool._checks, "admitted", full)
    assert client.post("/api/v1/check", json={"code": ""}).status_code == 503


def test_a_run_stops_when_the_client_leaves(monkeypatch: pytest.MonkeyPatch) -> None:
    # Through the ASGI app, as the server calls it: ■ closes the connection mid-run.
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "run_max_steps", 10**12)
    monkeypatch.setattr(get_settings(), "run_timeout_seconds", 60.0)
    code = "ΠΡΟΓΡΑΜΜΑ Π\nΑΡΧΗ\nΟΣΟ ΑΛΗΘΗΣ ΕΠΑΝΑΛΑΒΕ\nΤΕΛΟΣ_ΕΠΑΝΑΛΗΨΗΣ\nΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ\n"
    payload = json.dumps({"code": code}).encode()
    sent: list[dict] = []
    calls = 0

    async def receive() -> dict:
        nonlocal calls
        calls += 1
        if calls == 1:
            return {"type": "http.request", "body": payload, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message: dict) -> None:
        sent.append(message)

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "path": "/api/v1/run",
        "raw_path": b"/api/v1/run",
        "query_string": b"",
        "root_path": "",
        "scheme": "http",
        "headers": [(b"content-type", b"application/json")],
        "client": ("test", 1),
        "server": ("test", 80),
    }
    started = time.monotonic()
    asyncio.run(asyncio.wait_for(app(scope, receive, send), timeout=30))
    assert time.monotonic() - started < 10  # the 60 s timeout never came into it
    assert sent[0]["status"] == 200


def test_a_long_run_goes_on_while_the_client_is_there(client: TestClient) -> None:
    # Past the clock checks, so a wrong "disconnected" would end it.
    code = (
        "ΠΡΟΓΡΑΜΜΑ Π\nΜΕΤΑΒΛΗΤΕΣ\nΑΚΕΡΑΙΕΣ: i\nΑΡΧΗ\nΓΙΑ i ΑΠΟ 1 ΜΕΧΡΙ 1000\n"
        "ΤΕΛΟΣ_ΕΠΑΝΑΛΗΨΗΣ\nΓΡΑΨΕ i\nΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ\n"
    )
    body = client.post("/api/v1/run", json={"code": code}).json()
    assert (body["status"], body["output"]) == ("ok", ["1001"])


def test_agent_runs_one_reply_at_a_time(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.agent import usage
    from app.api.v1.endpoints import agent
    from app.core.config import get_settings
    from app.core.db import get_db

    async def no_db():
        yield None

    async def migrated(*_):
        return True

    async def never_charged(*_):
        raise AssertionError("a refused message is not charged")

    student = uuid.uuid4()
    monkeypatch.setattr(get_settings(), "openai_api_key", "sk-test")
    monkeypatch.setattr(agent, "has_migration", migrated)
    monkeypatch.setattr(agent, "plan_for", free_plan)
    monkeypatch.setattr(agent, "reserve_message", never_charged)
    monkeypatch.setitem(client.app.dependency_overrides, get_db, no_db)
    slot = usage.start_reply(student)
    assert slot is not None and usage.start_reply(student) is None
    try:
        res = client.post(
            "/api/v1/agent/chat",
            json={"message": "Γεια", "code": ""},
            headers=auth_header(student),
        )
        assert res.status_code == 409
    finally:
        usage.end_reply(student, slot)
    assert not usage.replying(student)


def test_a_stale_reply_slot_stops_counting(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.agent import usage

    student = uuid.uuid4()
    old = usage.start_reply(student)
    assert old is not None
    monkeypatch.setitem(usage._replying, student, old - usage.REPLY_SLOT_SECONDS)
    new = usage.start_reply(student)
    assert new is not None
    usage.end_reply(student, old - usage.REPLY_SLOT_SECONDS)  # the old stream ends late
    assert usage.replying(student)  # it doesn't free the new reply's slot
    usage.end_reply(student, new)


def test_a_reply_runs_to_its_end_past_the_daily_limit(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The limit is checked only before a message (the 429): a reply it let start is
    never cut off halfway, however many tokens its model calls use. All of it counts."""
    from dataclasses import replace

    from agents.models.interface import Model
    from openai.types.responses import (
        Response,
        ResponseCompletedEvent,
        ResponseFunctionToolCall,
        ResponseOutputMessage,
        ResponseOutputText,
        ResponseUsage,
    )
    from openai.types.responses.response_usage import (
        InputTokensDetails,
        OutputTokensDetails,
    )

    from app.agent import stream
    from app.api.v1.endpoints import agent
    from app.core.plans import get_plan

    big = 60_000  # each call: three times the free plan's whole day

    def completed(output: list) -> ResponseCompletedEvent:
        response = Response(
            id="resp",
            created_at=0,
            model="fake",
            object="response",
            output=output,
            parallel_tool_calls=False,
            tool_choice="auto",
            tools=[],
            usage=ResponseUsage(
                input_tokens=big,
                output_tokens=0,
                total_tokens=big,
                input_tokens_details=InputTokensDetails(cached_tokens=0, cache_write_tokens=0),
                output_tokens_details=OutputTokensDetails(reasoning_tokens=0),
            ),
        )
        return ResponseCompletedEvent(
            type="response.completed", response=response, sequence_number=0
        )

    class TwoCalls(Model):  # runs the student's program, then answers
        calls = 0

        async def get_response(self, *_, **__):
            raise AssertionError("the reply streams")

        async def stream_response(self, *_, **__):
            TwoCalls.calls += 1
            if TwoCalls.calls == 1:
                call = ResponseFunctionToolCall(
                    type="function_call",
                    call_id="call",
                    name="run_program",
                    arguments='{"inputs": []}',
                )
                yield completed([call])
            else:
                text = ResponseOutputText(type="output_text", text="Τέλος", annotations=[])
                message = ResponseOutputMessage(
                    type="message", id="msg", role="assistant", status="completed", content=[text]
                )
                yield completed([message])

    class Db:
        async def scalar(self, *_):
            return None

        def add(self, obj):
            obj.id = uuid.uuid4()

        async def commit(self):
            pass

    async def use_db():
        yield Db()

    async def migrated(*_):
        return True

    plan = replace(get_plan("free"), daily_tokens=30_000)  # whatever .env says

    async def plan_for(*_):
        return plan

    async def last_message(*_):  # this message's charge uses up the day
        return plan.daily_tokens

    recorded = []

    async def record_usage(_, reserved, u):
        recorded.append((reserved, u.input_tokens + u.output_tokens))

    def fake_model(*args, run_config, **kwargs):  # what the endpoint asks for, on TwoCalls
        return stream.stream_reply(
            *args, run_config=replace(run_config, model=TwoCalls()), **kwargs
        )

    monkeypatch.setattr(get_settings(), "openai_api_key", "sk-test")
    monkeypatch.setattr(get_settings(), "agent_max_turns", 12)  # whatever .env says
    monkeypatch.setattr(agent, "has_migration", migrated)
    monkeypatch.setattr(agent, "plan_for", plan_for)
    monkeypatch.setattr(agent, "reserve_message", last_message)
    monkeypatch.setattr(agent, "record_usage", record_usage)
    monkeypatch.setattr(agent, "stream_reply", fake_model)
    monkeypatch.setattr(agent, "conversation_session", lambda _: None)
    monkeypatch.setitem(client.app.dependency_overrides, get_db, use_db)
    body = {"message": "Τρέξε το πρόγραμμά μου", "code": "ΠΡΟΓΡΑΜΜΑ Α\nΑΡΧΗ\nΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ"}
    res = client.post("/api/v1/agent/chat", json=body, headers=auth_header())

    assert res.status_code == 200
    assert TwoCalls.calls == 2  # the second call, past the day's limit, still ran
    assert res.text.endswith("event: done\ndata: {}\n\n")
    assert "event: error" not in res.text
    assert recorded == [(1_000, 2 * big)]  # and all of it is recorded


def test_a_stream_closed_at_its_first_event_still_frees_the_slot() -> None:
    from app.agent.context import AgentContext
    from app.agent.stream import stream_reply

    finished = []

    async def on_usage(u):
        finished.append(u.input_tokens + u.output_tokens)

    async def close_early() -> None:
        replies = stream_reply(
            uuid.uuid4(), "Γεια", AgentContext(code="", mode="ask"), None, on_usage=on_usage
        )
        assert (await anext(replies)).startswith("event: conversation")
        await replies.aclose()  # the client left while the first event was being sent

    asyncio.run(close_early())
    assert finished == [0]  # on_usage ran: in the endpoint it frees the reply slot
