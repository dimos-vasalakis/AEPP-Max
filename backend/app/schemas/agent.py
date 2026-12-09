import base64
import binascii
import re
import uuid
from datetime import datetime
from typing import Self

from pydantic import BaseModel, Field, field_validator, model_validator

from app.agent.context import AgentMode
from app.core.plans import Effort
from app.glossa import Language
from app.schemas.run import MAX_SOURCE_CHARS
from app.schemas.text import StoredText

# Photos sent with a message (the browser shrinks them to JPEG first, AgentPanel.tsx).
MAX_IMAGES = 3
MAX_IMAGE_CHARS = 1_500_000  # a data URL's; about 1.1 MB of image
# Data URLs only: an https URL would have OpenAI fetch whatever the student points at.
_IMAGE_URL = re.compile(r"data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})")


class ChatRequest(BaseModel):
    conversation_id: uuid.UUID | None = None  # None starts a new conversation
    program_id: uuid.UUID | None = None  # the saved program being edited, if any
    # The title comes from it. Empty only with images (a photo of the exercise says it).
    message: StoredText = Field(max_length=4_000)
    images: list[str] = Field(default=[], max_length=MAX_IMAGES)
    code: str = Field(max_length=MAX_SOURCE_CHARS)  # the editor's current content
    language: Language = "glossa"  # the editor's: Πρόγραμμα or Αλγόριθμος
    mode: AgentMode = "ask"
    approve: bool = False  # Agent mode: edits wait for the student's approval
    effort: Effort | None = None  # the student's /effort; None = the server's default

    @field_validator("images")
    @classmethod
    def _data_urls(cls, images: list[str]) -> list[str]:
        for image in images:
            match = _IMAGE_URL.fullmatch(image) if len(image) <= MAX_IMAGE_CHARS else None
            if match is None:
                raise ValueError("Images must be JPEG, PNG or WebP data URLs")
            try:
                base64.b64decode(match.group(2), validate=True)
            except binascii.Error as e:
                raise ValueError("Image data is not valid base64") from e
        return images

    @model_validator(mode="after")
    def _says_something(self) -> Self:
        if not self.message.strip() and not self.images:
            raise ValueError("A message needs text or images")
        return self


class AgentUsageOut(BaseModel):
    """Today's agent use against the daily limit (agent/usage.py)."""

    tokens: int
    messages: int
    limit: int  # tokens a day; 0 means no limit
    resets_at: datetime  # the next midnight, Athens time


class TranscriptOut(BaseModel):
    """A voice recording's text (POST /agent/transcribe)."""

    text: str
