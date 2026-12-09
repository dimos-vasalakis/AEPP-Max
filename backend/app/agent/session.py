import uuid

from agents import SessionSettings, TResponseInputItem
from agents.extensions.memory import SQLAlchemySession

from app.core.db import get_engine
from app.schemas.agent import MAX_IMAGES

# What a reply sends of the history: the latest items (messages, tool calls and
# their output), so a long conversation can't make every model call huge. The SDK
# drops a tool output whose call fell outside it.
HISTORY_ITEMS = 60
# Of the photos in that window, only the newest are sent as images; each costs about
# 1k tokens on every model call. Older ones become a note, so the model knows there was one.
# As many as one message takes, so a three-page exercise stays whole for the follow-up.
KEPT_IMAGES = MAX_IMAGES
OLDER_PHOTO = "[φωτογραφία που έστειλε ο μαθητής νωρίτερα]"


def whole_turns(items: list[TResponseInputItem]) -> list[TResponseInputItem]:
    """`items` from the first message of the student's on."""
    for i, item in enumerate(items):
        if item.get("role") == "user":
            return items[i:]
    return []


def older_photos_as_text(
    items: list[TResponseInputItem], keep: int = KEPT_IMAGES
) -> list[TResponseInputItem]:
    """`items` with all but the newest `keep` images replaced by OLDER_PHOTO. A new
    list: the items read from the database are left as they are."""
    pruned: list[TResponseInputItem] = []
    for item in reversed(items):
        content = item.get("content")
        if isinstance(content, list) and any(
            isinstance(part, dict) and part.get("type") == "input_image" for part in content
        ):
            parts = []
            for part in content:
                if isinstance(part, dict) and part.get("type") == "input_image":
                    if keep > 0:
                        keep -= 1
                    else:
                        part = {"type": "input_text", "text": OLDER_PHOTO}
                parts.append(part)
            item = {**item, "content": parts}  # type: ignore[typeddict-item]
        pruned.append(item)
    pruned.reverse()
    return pruned


class ConversationSession(SQLAlchemySession):
    async def get_items(self, limit: int | None = None) -> list[TResponseInputItem]:
        items = await super().get_items(limit)
        # A full window may start in the middle of a reply: a tool call there has lost
        # the reasoning it came with, which OpenAI may refuse. Only the history a reply
        # sends; the SDK also reads the last few items, to check what it saved.
        if limit != HISTORY_ITEMS:
            return items
        if len(items) == HISTORY_ITEMS:
            items = whole_turns(items)
        return older_photos_as_text(items)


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
