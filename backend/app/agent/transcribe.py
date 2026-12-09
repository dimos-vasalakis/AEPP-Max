"""A student's recorded voice, turned into the agent's message box text.

The audio goes to OpenAI's speech-to-text and nowhere else: it's never stored or
logged (/privacy), and the text goes back to the box for the student to check.
"""

from functools import cache

from openai import AsyncOpenAI

from app.core.config import get_settings

# About two minutes of speech as browsers record it (Opus or AAC); the panel stops
# recording at 120 s. Under core/body_limit.py's 4 MB.
MAX_AUDIO_BYTES = 3 * 1024 * 1024
TIMEOUT_SECONDS = 30

# The file name tells OpenAI the format. What MediaRecorder gives: webm (Chrome,
# Firefox, Edge), mp4 (Safari); the rest for uploads from other recorders.
EXTENSIONS = {
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mp4": "mp4",
    "audio/x-m4a": "m4a",
    "audio/m4a": "m4a",
    "audio/aac": "m4a",
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
}

# Guides the spelling: ΓΛΩΣΣΑ's words as the textbook writes them, so a student who
# says «τέλος αν» gets ΤΕΛΟΣ_ΑΝ. In Greek, as the docs advise (the audio's language).
PROMPT = (
    "Ένας μαθητής εξηγεί μια άσκηση Πληροφορικής σε ΓΛΩΣΣΑ ή ψευδογλώσσα. "
    "Οι εντολές γράφονται με κεφαλαία, χωρίς τόνους: ΠΡΟΓΡΑΜΜΑ, ΜΕΤΑΒΛΗΤΕΣ, "
    "ΑΚΕΡΑΙΕΣ, ΠΡΑΓΜΑΤΙΚΕΣ, ΧΑΡΑΚΤΗΡΕΣ, ΛΟΓΙΚΕΣ, ΣΤΑΘΕΡΕΣ, ΑΡΧΗ, ΔΙΑΒΑΣΕ, "
    "ΓΡΑΨΕ, ΑΝ … ΤΟΤΕ, ΑΛΛΙΩΣ_ΑΝ, ΑΛΛΙΩΣ, ΤΕΛΟΣ_ΑΝ, ΓΙΑ … ΑΠΟ … ΜΕΧΡΙ … "
    "ΜΕ_ΒΗΜΑ, ΟΣΟ … ΕΠΑΝΑΛΑΒΕ, ΤΕΛΟΣ_ΕΠΑΝΑΛΗΨΗΣ, ΑΡΧΗ_ΕΠΑΝΑΛΗΨΗΣ, "
    "ΜΕΧΡΙΣ_ΟΤΟΥ, ΕΠΙΛΕΞΕ, ΠΕΡΙΠΤΩΣΗ, ΤΕΛΟΣ_ΕΠΙΛΟΓΩΝ, ΣΥΝΑΡΤΗΣΗ, ΔΙΑΔΙΚΑΣΙΑ, "
    "ΚΑΛΕΣΕ, ΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ, DIV, MOD, ΚΑΙ, Ή, ΟΧΙ, ΑΛΗΘΗΣ, ΨΕΥΔΗΣ."
)


class AudioTypeError(ValueError):
    """Not a format OpenAI's speech-to-text takes."""


@cache
def _client(api_key: str) -> AsyncOpenAI:
    # No retries: the student is waiting, and can press 🎤 again.
    return AsyncOpenAI(api_key=api_key, timeout=TIMEOUT_SECONDS, max_retries=0)


def extension(content_type: str) -> str:
    """The file extension for a recording's type (`audio/webm;codecs=opus` → webm)."""
    ext = EXTENSIONS.get(content_type.split(";")[0].strip().lower())
    if ext is None:
        raise AudioTypeError(content_type)
    return ext


async def transcribe(audio: bytes, content_type: str) -> tuple[str, int]:
    """The recording's text and the tokens it cost (0 when OpenAI bills by duration)."""
    settings = get_settings()
    result = await _client(settings.openai_api_key).audio.transcriptions.create(
        file=(f"speech.{extension(content_type)}", audio, content_type),
        model=settings.openai_transcribe_model,
        language="el",
        prompt=PROMPT,
    )
    usage = result.usage
    tokens = usage.total_tokens if usage is not None and usage.type == "tokens" else 0
    return result.text.strip(), tokens
