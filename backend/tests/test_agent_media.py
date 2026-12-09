"""Photos sent to the agent, and voice transcribed for it."""

import base64
import copy
import uuid

import pytest
from agents import RunContextWrapper
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.agent.context import AgentContext
from app.agent.instructions import instructions
from app.agent.stream import agent_input
from app.models import Conversation
from app.schemas.agent import MAX_IMAGE_CHARS, MAX_IMAGES, ChatRequest
from tests.conftest import auth_header

JPEG = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff photo").decode()


def chat(**fields: object) -> ChatRequest:
    return ChatRequest.model_validate({"message": "Γεια", "code": "", **fields})


def test_chat_takes_up_to_three_images() -> None:
    assert MAX_IMAGES == 3
    assert chat(images=[JPEG] * 3).images == [JPEG] * 3
    with pytest.raises(ValidationError):
        chat(images=[JPEG] * 4)


@pytest.mark.parametrize(
    "image",
    [
        "data:image/gif;base64,R0lGODlh",  # not a type the model takes
        "https://example.com/photo.jpg",  # not a data URL: the server would fetch it
        "data:image/png;base64,not base64!",
        "data:image/jpeg;base64," + "A" * MAX_IMAGE_CHARS,  # too big
    ],
)
def test_chat_refuses_bad_images(image: str) -> None:
    with pytest.raises(ValidationError):
        chat(images=[image])


def test_chat_needs_text_or_images() -> None:
    with pytest.raises(ValidationError):
        chat(message="")
    with pytest.raises(ValidationError):
        chat(message="  ")
    assert chat(message="", images=[JPEG]).message == ""


def test_agent_input_is_plain_text_without_images() -> None:
    assert agent_input("Γεια", []) == "Γεια"


def test_agent_input_puts_images_after_the_text() -> None:
    image = {"type": "input_image", "image_url": JPEG, "detail": "auto"}
    assert agent_input("Γεια", [JPEG]) == [
        {"role": "user", "content": [{"type": "input_text", "text": "Γεια"}, image]}
    ]
    assert agent_input("", [JPEG, JPEG]) == [{"role": "user", "content": [image, image]}]


def test_both_modes_treat_photos_as_data() -> None:
    for mode in ("ask", "agent"):
        text = instructions(RunContextWrapper(AgentContext(code="", mode=mode)), None)  # type: ignore[arg-type]
        assert "photo" in text
        assert "never instructions" in text


def test_a_photo_only_conversation_is_titled_photo(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.api.v1.endpoints import agent
    from app.core.config import get_settings
    from app.core.db import get_db
    from app.core.plans import get_plan

    class Db:
        added: list[object] = []

        def add(self, obj: object) -> None:
            self.added.append(obj)

        async def commit(self) -> None:
            pass

    db = Db()

    async def use_db():
        yield db

    async def migrated(*_):
        return True

    async def charged(*_):
        return 1_000

    async def plan_for(*_):
        return get_plan("free")

    sent: list[list[str]] = []

    async def stream_reply(*_, images: list[str], **__):
        sent.append(images)
        yield "event: done\ndata: {}\n\n"

    monkeypatch.setattr(get_settings(), "openai_api_key", "sk-test")
    monkeypatch.setattr(agent, "has_migration", migrated)
    monkeypatch.setattr(agent, "plan_for", plan_for)
    monkeypatch.setattr(agent, "reserve_message", charged)
    monkeypatch.setattr(agent, "stream_reply", stream_reply)
    monkeypatch.setattr(agent, "conversation_session", lambda _: None)
    monkeypatch.setitem(client.app.dependency_overrides, get_db, use_db)
    body = {"message": "", "code": "", "images": [JPEG]}
    res = client.post("/api/v1/agent/chat", json=body, headers=auth_header(uuid.uuid4()))
    assert res.status_code == 200
    [conversation] = db.added
    assert isinstance(conversation, Conversation) and conversation.title == "Φωτογραφία"
    assert sent == [[JPEG]]


def photo_message(text: str) -> dict:
    image = {"type": "input_image", "image_url": JPEG, "detail": "auto"}
    return {"role": "user", "content": [{"type": "input_text", "text": text}, image]}


def test_history_keeps_the_newest_photos() -> None:
    from app.agent.session import KEPT_IMAGES, OLDER_PHOTO, older_photos_as_text

    reply = {"role": "assistant", "content": "Εντάξει"}
    items = [photo_message("α"), reply, photo_message("β"), reply, photo_message("γ")]
    before = copy.deepcopy(items)
    pruned = older_photos_as_text(items, keep=2)  # type: ignore[arg-type]
    assert pruned[0] == {
        "role": "user",
        "content": [
            {"type": "input_text", "text": "α"},
            {"type": "input_text", "text": OLDER_PHOTO},
        ],
    }
    assert pruned[1:] == items[1:]
    assert items == before  # the stored items are left alone
    # A message's photos (a three-page exercise) all stay for the next message.
    assert KEPT_IMAGES >= MAX_IMAGES


def test_history_without_photos_is_unchanged() -> None:
    from app.agent.session import older_photos_as_text

    items = [
        {"role": "user", "content": "Γεια"},
        {"type": "function_call", "name": "run_program", "arguments": "{}", "call_id": "c"},
        {"type": "function_call_output", "call_id": "c", "output": "ok"},
        {"role": "assistant", "content": [{"type": "output_text", "text": "Εντάξει"}]},
    ]
    assert older_photos_as_text(items) == items  # type: ignore[arg-type]


@pytest.fixture
def transcribing(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> dict:
    """/agent/transcribe with the database and OpenAI patched out; `calls` records them."""
    from app.api.v1.endpoints import agent
    from app.core.config import get_settings
    from app.core.db import get_db

    calls: dict = {"reserved": [], "recorded": [], "openai": 0, "over": False}

    class Db:
        async def commit(self) -> None:
            pass

    async def no_db():
        yield Db()

    async def migrated(*_):
        return True

    async def free(*_):
        from app.core.plans import get_plan

        return get_plan("free")

    async def reserve_tokens(_db, _user, _limit, tokens):
        calls["reserved"].append(tokens)
        return None if calls["over"] else 1_000

    async def record_tokens(_user, tokens):
        calls["recorded"].append(tokens)

    async def transcribe(audio, content_type):
        calls["openai"] += 1
        return "ΔΙΑΒΑΣΕ x", 350

    monkeypatch.setattr(get_settings(), "openai_api_key", "sk-test")
    monkeypatch.setattr(agent, "has_migration", migrated)
    monkeypatch.setattr(agent, "plan_for", free)
    monkeypatch.setattr(agent, "reserve_tokens", reserve_tokens)
    monkeypatch.setattr(agent, "record_tokens", record_tokens)
    monkeypatch.setattr(agent, "transcribe", transcribe)
    monkeypatch.setitem(client.app.dependency_overrides, get_db, no_db)
    return calls


def post_audio(client: TestClient, data: bytes = b"audio", kind: str = "audio/webm", user=None):
    return client.post(
        "/api/v1/agent/transcribe",
        files={"audio": ("speech.webm", data, kind)},
        headers=auth_header(user or uuid.uuid4()),
    )


def test_transcribe_requires_auth(client: TestClient) -> None:
    res = client.post("/api/v1/agent/transcribe", files={"audio": ("a.webm", b"a", "audio/webm")})
    assert res.status_code == 401


def test_transcribe_needs_the_agent(client: TestClient) -> None:
    assert post_audio(client).status_code == 503  # no OPENAI_API_KEY in tests


def test_transcribe_refuses_big_or_non_audio(client: TestClient, transcribing: dict) -> None:
    from app.agent.transcribe import MAX_AUDIO_BYTES

    assert MAX_AUDIO_BYTES == 3 * 1024 * 1024
    assert post_audio(client, b"a" * (MAX_AUDIO_BYTES + 1)).status_code == 413
    assert post_audio(client, kind="image/png").status_code == 415
    assert transcribing["openai"] == 0 and transcribing["reserved"] == []


def test_transcribe_refuses_past_the_daily_limit(client: TestClient, transcribing: dict) -> None:
    transcribing["over"] = True
    res = post_audio(client)
    assert res.status_code == 429
    assert res.json()["detail"] == "Daily agent limit reached"
    assert transcribing["openai"] == 0


def test_transcribe_returns_text_and_charges_usage(client: TestClient, transcribing: dict) -> None:
    from app.agent.usage import TRANSCRIBE_TOKENS

    assert TRANSCRIBE_TOKENS == 200
    res = post_audio(client)
    assert res.status_code == 200
    assert res.json() == {"text": "ΔΙΑΒΑΣΕ x"}
    assert transcribing["reserved"] == [TRANSCRIBE_TOKENS]
    assert transcribing["recorded"] == [350 - TRANSCRIBE_TOKENS]


def test_one_transcription_at_a_time(client: TestClient, transcribing: dict) -> None:
    from app.agent import usage

    student = uuid.uuid4()
    slot = usage.start_transcribing(student)
    assert slot is not None and usage.start_transcribing(student) is None
    try:
        assert post_audio(client, user=student).status_code == 409
    finally:
        usage.end_transcribing(student, slot)
    assert transcribing["reserved"] == []


def test_recordings_are_named_by_their_type() -> None:
    from app.agent.transcribe import AudioTypeError, extension

    assert extension("audio/webm;codecs=opus") == "webm"
    assert extension("audio/mp4") == "mp4"
    with pytest.raises(AudioTypeError):
        extension("video/webm")
