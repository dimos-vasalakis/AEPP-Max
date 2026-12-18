from typing import Annotated

from pydantic import BaseModel, Field

from app.glossa import MAX_INPUTS, ErrorInfo, Flowchart, Language

MAX_SOURCE_CHARS = 50_000
# One ΔΙΑΒΑΣΕ value; OutputPanel's input box has the same maxLength.
MAX_INPUT_CHARS = 1_000


class RunRequest(BaseModel):
    code: str = Field(max_length=MAX_SOURCE_CHARS)
    inputs: list[Annotated[str, Field(max_length=MAX_INPUT_CHARS)]] = Field(
        default_factory=list, max_length=MAX_INPUTS
    )
    trace: bool = False
    language: Language = "glossa"  # "pseudocode": the editor is on Αλγόριθμος
    autofill: bool = False  # Αυτόματες τιμές: ΔΙΑΒΑΣΕ gets made-up values past `inputs`


class CheckRequest(BaseModel):
    code: str = Field(max_length=MAX_SOURCE_CHARS)
    language: Language = "glossa"


class CheckResult(BaseModel):
    error: ErrorInfo | None  # the first error; None when the program is valid


class FlowchartResult(BaseModel):
    flowchart: Flowchart | None  # None when the program has an error
    error: ErrorInfo | None
