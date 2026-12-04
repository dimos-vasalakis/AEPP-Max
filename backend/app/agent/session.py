import uuid

from agents import SessionSettings, TResponseInputItem
from agents.extensions.memory import SQLAlchemySession

from app.core.db import get_engine

# What a reply sends of the history: the latest items (messages, tool calls and
# their output), so a long conversation can't make every model call huge. The SDK
# drops a tool output whose call fell outside it.
HISTORY_ITEMS = 60


def whole_turns(items: list[TResponseInputItem]) -> list[TResponseInputItem]:
    """`items` from the first message of the student's on."""
    for i, item in enumerate(items):
        if item.get("role") == "user":
            return items[i:]
    return []


class ConversationSession(SQLAlchemySession):
    async def get_items(self, limit: int | None = None) -> list[TResponseInputItem]:
        items = await super().get_items(limit)
        # A full window may start in the middle of a reply: a tool call there has lost
        # the reasoning it came with, which OpenAI may refuse. Only the history a reply
        # sends; the SDK also reads the last few items, to check what it saved.
        if limit == HISTORY_ITEMS and len(items) == HISTORY_ITEMS:
            return whole_turns(items)
        return items


def conversation_session(conversation_id: uuid.UUID) -> ConversationSession:
    """The SDK session holding a conversation's message history.

    Tables come from migration 0001 (see app/models/agent_session.py), so the
    SDK must not create them.
    """
    return ConversationSession(
        str(conversation_id),
        engine=get_engine(),
        create_tables=False,
        session_settings=SessionSettings(limit=HISTORY_ITEMS),
    )
