"""ΓΛΩΣΣΑ interpreter: source text → tokens → AST (+ static checks) → execution.

Pure Python, no I/O and no dependencies on the web app, so the /run and /check
endpoints, the agent's tools and the tests all share this code. The language
rules it must follow are in docs/glossa.md.
"""

from app.glossa.algorithm_interpreter import execute_algorithms
from app.glossa.algorithm_parser import parse_algorithms
from app.glossa.errors import GlossaError
from app.glossa.flowchart import Flowchart, TooDeep, build
from app.glossa.interpreter import execute
from app.glossa.lexer import Language, scan
from app.glossa.nodes import Algorithm, Program
from app.glossa.parser import parse
from app.glossa.result import MAX_INPUTS, ErrorInfo, RunLimits, RunResult, RunStatus, TraceStep

__all__ = [
    "MAX_INPUTS",
    "ErrorInfo",
    "Flowchart",
    "GlossaError",
    "Language",
    "RunLimits",
    "RunResult",
    "RunStatus",
    "TraceStep",
    "check",
    "compile_source",
    "flowchart",
    "run",
]

_TOO_DEEP = ErrorInfo(
    kind="syntax", message="Το πρόγραμμα έχει υπερβολικά πολλά φωλιασμένα επίπεδα."
)


def compile_source(source: str, language: Language = "glossa") -> Program | Algorithm | ErrorInfo:
    """The checked AST, or the first syntax or static error."""
    try:
        tokens, error = scan(source, language)
        return parse(tokens, error) if language == "glossa" else parse_algorithms(tokens, error)
    except GlossaError as exc:
        return exc.info()
    except RecursionError:
        return _TOO_DEEP


def check(source: str, language: Language = "glossa") -> ErrorInfo | None:
    """The first syntax or static error in the program, without running it."""
    compiled = compile_source(source, language)
    return compiled if isinstance(compiled, ErrorInfo) else None


def flowchart(source: str, language: Language = "glossa") -> Flowchart | ErrorInfo:
    """The Διάγραμμα ροής of a program or algorithm (flowchart.py), or its first error."""
    compiled = compile_source(source, language)
    if isinstance(compiled, ErrorInfo):
        return compiled
    try:
        return build(compiled, source, language)
    except (RecursionError, TooDeep):
        return ErrorInfo(
            kind="syntax",
            message="Το πρόγραμμα έχει υπερβολικά πολλά φωλιασμένα επίπεδα για διάγραμμα ροής.",
        )


def run(
    source: str,
    inputs: list[str] | None = None,
    *,
    language: Language = "glossa",
    limits: RunLimits | None = None,
    trace: bool = False,
    autofill: bool = False,
) -> RunResult:
    """Run a ΓΛΩΣΣΑ program, or a ψευδογλώσσα algorithm with language="pseudocode".
    `inputs` feed ΔΙΑΒΑΣΕ (and an algorithm's Δεδομένα) in order; once they run out,
    `autofill` makes up the next values (autofill.py) instead of asking for them.

    Never raises for mistakes in the student's program: syntax and runtime
    errors come back as status "error" with a Greek message and line number.
    CPU-bound, so async callers must use core/interpreter_pool.py (in_interpreter).
    """
    compiled = compile_source(source, language)
    if isinstance(compiled, ErrorInfo):
        return RunResult(status="error", error=compiled)
    run_with = execute_algorithms if isinstance(compiled, Algorithm) else execute
    return run_with(
        compiled,  # type: ignore[arg-type]
        inputs or [],
        limits=limits or RunLimits(),
        trace=trace,
        autofill=autofill,
    )
