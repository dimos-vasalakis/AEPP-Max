"""The agent's daily token limit, per student.

Every message is charged MESSAGE_TOKENS up front, in the same statement that
checks the limit, so parallel requests can't all slip past one stale total, and
a reply stopped before the model finishes still costs something (the SDK only
counts a response once it completes). After the run, what it used beyond that
(input + output, as the SDK counts them) is added. Days are Athens time.

A student has one reply running at a time (`start_reply`). A reply the limit let
start always runs to its end (up to agent_max_turns model calls), even past the
limit, so a task the student asked for is never left half done; what it spends past
the limit still counts, so their next message gets the 429 until midnight.
"""

import logging
import time
import uuid
from datetime import datetime

from agents import Usage
from sqlalchemy import Date, cast, func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_sessionmaker
from app.models import AgentUsage

logger = logging.getLogger("uvicorn.error")

# Greek students' day: the limit resets at midnight in Greece, not UTC.
TODAY = cast(func.timezone("Europe/Athens", func.now()), Date)

# The next midnight in Greece, when TODAY's total stops counting (as a timestamptz).
NEXT_RESET = text(
    "timezone('Europe/Athens', date_trunc('day', timezone('Europe/Athens', now()))"
    " + interval '1 day')"
)

# Charged for every message before it runs; about what a short reply costs.
MESSAGE_TOKENS = 1_000
# Charged for a voice recording before it's transcribed: about 20 s of speech.
TRANSCRIBE_TOKENS = 200


async def read_usage(db: AsyncSession, user_id: uuid.UUID) -> tuple[int, int, datetime]:
    """Today's tokens and messages for the student, and when they reset."""
    used = select(AgentUsage.tokens, AgentUsage.messages).where(
        AgentUsage.user_id == user_id, AgentUsage.day == TODAY
    )
    row = (await db.execute(used)).first()
    resets_at = await db.scalar(select(NEXT_RESET))
    tokens, messages = row if row is not None else (0, 0)
    return tokens, messages, resets_at


async def reserve_message(db: AsyncSession, user_id: uuid.UUID, limit: int) -> int | None:
    """Charge a message up front if today's total is still under `limit`, and return
    the new total (None: over the limit). Atomic: the upsert locks the row, so
    concurrent messages see each other's charges. The caller's commit makes it count."""
    return await _reserve(db, user_id, limit, MESSAGE_TOKENS, messages=1)


async def reserve_tokens(
    db: AsyncSession, user_id: uuid.UUID, limit: int, tokens: int
) -> int | None:
    """As `reserve_message`, for work that isn't a message (a voice transcription)."""
    return await _reserve(db, user_id, limit, tokens, messages=0)


async def _reserve(
    db: AsyncSession, user_id: uuid.UUID, limit: int, tokens: int, messages: int
) -> int | None:
    stmt = insert(AgentUsage).values(user_id=user_id, day=TODAY, tokens=tokens, messages=messages)
    stmt = stmt.on_conflict_do_update(
        index_elements=[AgentUsage.user_id, AgentUsage.day],
        set_={
            "tokens": AgentUsage.tokens + tokens,
            "messages": AgentUsage.messages + messages,
        },
        where=AgentUsage.tokens < limit,
    ).returning(AgentUsage.tokens)
    return await db.scalar(stmt)


async def record_usage(user_id: uuid.UUID, reserved: int, usage: Usage) -> None:
    """Add what a run used beyond its up-front charge. Runs after the reply, in its
    own session (the request's is gone by then); a failure is logged, not raised.
    Without a daily limit nothing was reserved, so the message is counted here."""
    extra = max(usage.input_tokens + usage.output_tokens - reserved, 0)
    await _add(user_id, extra, 1 if reserved == 0 else 0)


async def record_tokens(user_id: uuid.UUID, tokens: int) -> None:
    """Add tokens spent outside a reply (a transcription beyond its charge)."""
    await _add(user_id, tokens, 0)


async def _add(user_id: uuid.UUID, tokens: int, messages: int) -> None:
    if tokens == 0 and messages == 0:
        return
    stmt = insert(AgentUsage).values(user_id=user_id, day=TODAY, tokens=tokens, messages=messages)
    stmt = stmt.on_conflict_do_update(
        index_elements=[AgentUsage.user_id, AgentUsage.day],
        set_={
            "tokens": AgentUsage.tokens + stmt.excluded.tokens,
            "messages": AgentUsage.messages + stmt.excluded.messages,
        },
    )
    try:
        async with get_sessionmaker()() as db:
            await db.execute(stmt)
            await db.commit()
    except Exception:
        logger.exception("Could not record agent usage for user %s", user_id)


# Students with a reply running, and since when. In memory: Render runs one process.
_replying: dict[uuid.UUID, float] = {}
# A backstop: stream_reply frees the slot however its stream ends, but if a slot is
# ever left behind, after this long it stops counting. No reply runs that long.
REPLY_SLOT_SECONDS = 600


def replying(user_id: uuid.UUID) -> bool:
    started = _replying.get(user_id)
    return started is not None and time.monotonic() - started < REPLY_SLOT_SECONDS


def start_reply(user_id: uuid.UUID) -> float | None:
    """Take the student's one reply slot: its token for `end_reply`, or None if a
    reply of theirs is still running (another tab, a script). One at a time, or
    parallel messages would each run a whole reply (up to agent_max_turns model calls)
    before any is recorded."""
    return _take(_replying, user_id)


def end_reply(user_id: uuid.UUID, token: float) -> None:
    _free(_replying, user_id, token)


# Students with a voice recording being transcribed: one at a time, as replies.
_transcribing: dict[uuid.UUID, float] = {}


def start_transcribing(user_id: uuid.UUID) -> float | None:
    return _take(_transcribing, user_id)


def end_transcribing(user_id: uuid.UUID, token: float) -> None:
    _free(_transcribing, user_id, token)


def _take(slots: dict[uuid.UUID, float], user_id: uuid.UUID) -> float | None:
    started = slots.get(user_id)
    if started is not None and time.monotonic() - started < REPLY_SLOT_SECONDS:
        return None
    slots[user_id] = token = time.monotonic()
    return token


def _free(slots: dict[uuid.UUID, float], user_id: uuid.UUID, token: float) -> None:
    # Only its own slot: a stale one may have been taken over since.
    if slots.get(user_id) == token:
        del slots[user_id]
