from typing import Annotated

from agents import ModelSettings, RunConfig, Usage
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from openai.types.shared import Reasoning
from sentry_sdk import logger as sentry_logger
from sentry_sdk import metrics
from sqlalchemy import func, select
from sqlalchemy.orm import undefer

from app.agent.context import AgentContext
from app.agent.session import conversation_session
from app.agent.stream import stream_reply
from app.agent.usage import (
    MESSAGE_TOKENS,
    end_reply,
    read_usage,
    record_usage,
    replying,
    reserve_message,
    start_reply,
)
from app.api.v1.endpoints.programs import owned_program
from app.core.config import get_settings, is_unset
from app.core.db import DbSession, has_migration
from app.core.plans import plan_for
from app.core.security import CurrentUserDep
from app.models import Conversation
from app.schemas.agent import AgentUsageOut, ChatRequest

router = APIRouter(prefix="/agent", tags=["agent"])


async def require_agent() -> None:
    if is_unset(get_settings().openai_api_key):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Agent is not configured")


# Dependencies run in parameter order: auth (401), then this (503), then the DB.
AgentReady = Annotated[None, Depends(require_agent)]


@router.get("/usage")
async def usage(user: CurrentUserDep, db: DbSession) -> AgentUsageOut:
    """Today's agent use and the daily limit, for the student's Ρυθμίσεις."""
    if not await has_migration(db, "0003"):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Agent needs migration 0003")
    tokens, messages, resets_at = await read_usage(db, user.id)
    limit = (await plan_for(db, user.id)).daily_tokens
    return AgentUsageOut(tokens=tokens, messages=messages, limit=limit, resets_at=resets_at)


@router.post("/chat")
async def chat(
    body: ChatRequest, user: CurrentUserDep, _: AgentReady, db: DbSession
) -> StreamingResponse:
    """Send a message to the agent; the reply streams back as SSE (app/agent/stream.py)."""
    # The daily limit's table (agent/usage.py); migrations don't run on deploy.
    if not await has_migration(db, "0003"):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Agent needs migration 0003")
    # The plan sets the limit, the model and how hard /effort may make it think.
    plan = await plan_for(db, user.id)
    if body.effort is not None and body.effort not in plan.efforts:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Effort not in your plan")
    # Before the charge, so a message sent while another reply runs costs nothing.
    if replying(user.id):
        raise HTTPException(status.HTTP_409_CONFLICT, "A reply is already running")
    limit = plan.daily_tokens
    reserved = MESSAGE_TOKENS if limit > 0 else 0
    # Committed with the conversation below; an error before that refunds it.
    total = await reserve_message(db, user.id, limit) if reserved else None
    if reserved and total is None:
        # How often each plan's limit is hit, to tune AGENT_DAILY_TOKENS.
        metrics.count("agent.limit_reached", 1, attributes={"plan": plan.name})
        sentry_logger.info(
            "Daily agent limit reached on the {plan} plan",
            plan=plan.name,
            attributes={"user.id": str(user.id), "agent.daily_tokens": limit},
        )
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Daily agent limit reached")
    if body.program_id is not None:
        await owned_program(db, user, body.program_id)

    # Before 0010 the column isn't there: conversations then don't know their model.
    knows_model = await has_migration(db, "0010")
    conversation = None
    if body.conversation_id is not None:
        query = select(Conversation).where(
            Conversation.id == body.conversation_id, Conversation.user_id == user.id
        )
        if knows_model:
            query = query.options(undefer(Conversation.model))
        conversation = await db.scalar(query)
        if conversation is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")
        # The plan changed (or the plan's model did) while the IDE stayed open: the new
        # model may not read the old one's encrypted reasoning, so a new conversation.
        # The client sees its new id in the first event.
        if knows_model and conversation.model not in (None, plan.model):
            conversation = None
        else:
            conversation.updated_at = func.now()
    if conversation is None:
        conversation = Conversation(
            user_id=user.id,
            program_id=body.program_id,
            title=body.message.strip()[:80] or "Φωτογραφία",
        )
        if knows_model:
            conversation.model = plan.model
        db.add(conversation)
    await db.commit()

    context = AgentContext(
        code=body.code, mode=body.mode, approve=body.approve, language=body.language
    )
    run_config = RunConfig(
        model=plan.model,
        # Over the agent's own (tutor.py): only what the student picked.
        model_settings=ModelSettings(reasoning=Reasoning(effort=body.effort))
        if body.effort
        else None,
        tracing_disabled=True,  # as main.py: students' messages never go to OpenAI's Traces
    )
    # Taken only now, so nothing above has to give it back. Two messages that both
    # passed `replying` above (sent at the same instant) are both charged; one runs.
    slot = start_reply(user.id)
    if slot is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "A reply is already running")

    async def finish(usage: Usage) -> None:
        try:
            await record_usage(user.id, reserved, usage)
        finally:
            end_reply(user.id, slot)

    return StreamingResponse(
        stream_reply(
            conversation.id,
            body.message,
            context,
            conversation_session(conversation.id),
            on_usage=finish,
            run_config=run_config,
            # What was left of the day before this message's charge.
            budget=None if total is None else limit - total + reserved,
            images=body.images,
        ),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
