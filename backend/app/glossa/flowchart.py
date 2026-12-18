"""Διάγραμμα ροής: a checked program or algorithm as the textbook draws it.

This builds the chart's structure: what each shape says, and which blocks branch or
loop. The IDE lays it out and draws it. The conventions come from the textbook
(«Ανάπτυξη Εφαρμογών σε Προγραμματιστικό Περιβάλλον», §2.3 and Σχ. 2.1–2.6) and
the exam's model answers (2022 Β2). docs/glossa.md, "Διάγραμμα ροής", lists them:
- Αρχή and Τέλος are ellipses. A rectangle is «μία ή περισσότερες πράξεις», so
  consecutive assignments share one. Input and output use a slanted parallelogram,
  and a condition is a diamond with ΝΑΙ/ΟΧΙ exits.
- ΓΙΑ is drawn as the textbook draws it (Σχ. 2.6): the counter's first value, a
  diamond (≤ the last value, or ≥ for a negative step), and the step added after
  the body. In other words it is the ΟΣΟ it stands for.
- ΑΝ…ΑΛΛΙΩΣ_ΑΝ and ΕΠΙΛΕΞΕ are a row of diamonds (Σχ. 2.4), one per condition.

Pure, like the rest of the interpreter: AST in, dataclasses out.
"""

from dataclasses import dataclass, field
from typing import Literal

from app.glossa import nodes as n
from app.glossa.lexer import _LINE_BREAK, Language, normalize

FlowKind = Literal["process", "io", "call", "if", "chain", "while", "until"]


@dataclass
class FlowCase:
    """One diamond of a chain and what runs on its ΝΑΙ."""

    condition: str
    line: int
    body: list["FlowNode"] = field(default_factory=list)


@dataclass
class FlowNode:
    """One shape, or one block that branches or loops.

    process: `text` holds one line per statement, since consecutive assignments
      share a rectangle.
    io / call: one line of text.
    if: `text` is the condition; `body` runs on ΝΑΙ, `otherwise` on ΟΧΙ (None
      when there is no ΑΛΛΙΩΣ).
    chain: `cases` are tried in order (ΑΛΛΙΩΣ_ΑΝ, ΕΠΙΛΕΞΕ); `otherwise` is the
      last ΟΧΙ.
    while: the diamond comes first and ΝΑΙ runs `body` (ΟΣΟ, and ΓΙΑ).
    until: `body` runs first, then the diamond; ΟΧΙ goes back (ΜΕΧΡΙΣ_ΟΤΟΥ).
    `lines` are the source lines of `text`, one each.
    """

    kind: FlowKind
    text: list[str]
    lines: list[int]
    body: list["FlowNode"] = field(default_factory=list)
    otherwise: list["FlowNode"] | None = None
    cases: list[FlowCase] = field(default_factory=list)


@dataclass
class FlowUnit:
    """One chart: the program (or the first algorithm), then each subprogram."""

    title: str  # «ΠΡΟΓΡΑΜΜΑ Εμβαδόν», «ΣΥΝΑΡΤΗΣΗ Μέγιστο(α, β): ΑΚΕΡΑΙΑ», «Αλγόριθμος Χ»
    body: list[FlowNode]


@dataclass
class Flowchart:
    units: list[FlowUnit]


# How ψευδογλώσσα writes the words a chart uses, as the textbook does
# (frontend's PSEUDOCODE_SPELLING).
_PSEUDOCODE = {
    "ΔΙΑΒΑΣΕ": "Διάβασε", "ΓΡΑΨΕ": "Γράψε", "ΕΜΦΑΝΙΣΕ": "Εμφάνισε",
    "ΕΚΤΥΠΩΣΕ": "Εκτύπωσε", "ΑΝΤΙΜΕΤΑΘΕΣΕ": "Αντιμετάθεσε", "ΚΑΛΕΣΕ": "Κάλεσε",
    "ΚΑΙ": "και", "Η": "ή", "ΟΧΙ": "όχι", "DIV": "div", "MOD": "mod",
    "ΑΛΗΘΗΣ": "Αληθής", "ΨΕΥΔΗΣ": "Ψευδής", "ΔΕΔΟΜΕΝΑ": "Δεδομένα",
    "ΑΠΟΤΕΛΕΣΜΑΤΑ": "Αποτελέσματα",
}  # fmt: skip
# ΓΛΩΣΣΑ's own: only the ones whose spelling differs from the normalized key.
_GLOSSA = {"Η": "Ή"}

# The textbook's charts write comparisons and assignment with math symbols (Σχ. 2.6: i ≤ 100).
_SYMBOLS = {"<=": "≤", ">=": "≥", "<>": "≠"}
ARROW = "←"

# Precedence, lowest first, as parser.py parses: Η, ΚΑΙ, ΟΧΙ, comparison, + -,
# * / DIV MOD, a sign, ^, then a value.
_BINARY = {
    "Η": 1, "ΚΑΙ": 2, "=": 4, "<>": 4, "<": 4, ">": 4, "<=": 4, ">=": 4,
    "+": 5, "-": 5, "*": 6, "/": 6, "DIV": 6, "MOD": 6, "^": 8,
}  # fmt: skip
_NOT, _SIGN, _VALUE = 3, 7, 9

# Blocks inside blocks a chart may have: deeper, its JSON nests past what the API serializes.
MAX_NESTING = 100


class TooDeep(Exception):
    """The program nests more than MAX_NESTING blocks."""


def build(unit: n.Program | n.Algorithm, source: str, language: Language) -> Flowchart:
    """The chart of a program or algorithm that compiled (glossa.compile_source)."""
    printer = _Printer(source, language, unit.constants)
    units = [printer.unit(unit)]
    units.extend(printer.unit(sub) for sub in unit.subprograms)
    return Flowchart(units=units)


class _Printer:
    def __init__(self, source: str, language: Language, constants: list[n.Constant]):
        # The lexer's line breaks: str.splitlines() also breaks at \f, \v, \u2028, which it doesn't.
        self.lines = _LINE_BREAK.split(source)
        self.depth = 0
        self.language = language
        # The main program's constants are visible in its subprograms too, so ΓΙΑ's
        # ΜΕ_ΒΗΜΑ can be a constant whose sign is known.
        self.constants = {c.key: c.value for c in constants}

    def word(self, key: str) -> str:
        """A reserved word as this language writes it."""
        if self.language == "pseudocode":
            return _PSEUDOCODE.get(key, key)
        return _GLOSSA.get(key, key)

    # Units

    def unit(self, unit: n.Program | n.Algorithm | n.Function | n.Procedure) -> FlowUnit:
        saved = self.constants
        self.constants = saved | {c.key: c.value for c in unit.constants}
        body = self.block(unit.body)
        if isinstance(unit, n.Algorithm):
            if unit.data:
                body.insert(0, self.marked("ΔΕΔΟΜΕΝΑ", unit.data, unit.line))
            if unit.results:
                body.append(self.marked("ΑΠΟΤΕΛΕΣΜΑΤΑ", unit.results, unit.line))
        self.constants = saved
        return FlowUnit(title=self.title(unit), body=body)

    def marked(self, key: str, names: list[n.Name], line: int) -> FlowNode:
        """Δεδομένα // α, β // or Αποτελέσματα: what an algorithm takes in or gives out."""
        listed = ", ".join(name.name for name in names)
        return FlowNode(kind="io", text=[f"{self.word(key)} // {listed} //"], lines=[line])

    def title(self, unit: n.Program | n.Algorithm | n.Function | n.Procedure) -> str:
        if isinstance(unit, n.Algorithm):
            return f"Αλγόριθμος {unit.name}"
        if isinstance(unit, n.Program):
            return f"ΠΡΟΓΡΑΜΜΑ {unit.name}"
        params = ", ".join(p.name for p in unit.params)
        if isinstance(unit, n.Function):
            return f"ΣΥΝΑΡΤΗΣΗ {unit.name}({params}): {unit.return_type}"
        return f"ΔΙΑΔΙΚΑΣΙΑ {unit.name}({params})"

    # Statements

    def block(self, statements: list[n.Stmt]) -> list[FlowNode]:
        self.depth += 1
        if self.depth > MAX_NESTING:
            raise TooDeep
        try:
            return self.sequence(statements)
        finally:
            self.depth -= 1

    def sequence(self, statements: list[n.Stmt]) -> list[FlowNode]:
        nodes: list[FlowNode] = []
        for stmt in statements:
            for node in self.statement(stmt):
                last = nodes[-1] if nodes else None
                # «Ορθογώνιο: την εκτέλεση μίας ή περισσότερων πράξεων»: assignments in a
                # row share one.
                if node.kind == "process" and last is not None and last.kind == "process":
                    last.text.extend(node.text)
                    last.lines.extend(node.lines)
                else:
                    nodes.append(node)
        return nodes

    def statement(self, stmt: n.Stmt) -> list[FlowNode]:
        match stmt:
            case n.Assign():
                text = f"{self.expr(stmt.target)} {ARROW} {self.expr(stmt.value)}"
                return [FlowNode(kind="process", text=[text], lines=[stmt.line])]
            case n.Swap():
                first, second = self.expr(stmt.first), self.expr(stmt.second)
                text = f"{self.word('ΑΝΤΙΜΕΤΑΘΕΣΕ')} {first}, {second}"
                return [FlowNode(kind="process", text=[text], lines=[stmt.line])]
            case n.Read():
                targets = ", ".join(self.expr(t) for t in stmt.targets)
                return [self.io(f"{self.word('ΔΙΑΒΑΣΕ')} {targets}", stmt.line)]
            case n.Write():
                values = ", ".join(self.expr(v) for v in stmt.values)
                return [self.io(f"{self.keyword(stmt)} {values}".rstrip(), stmt.line)]
            case n.CallProcedure():
                args = ", ".join(self.expr(a) for a in stmt.args)
                call = f"{stmt.name}({args})" if stmt.args else stmt.name
                text = f"{self.word('ΚΑΛΕΣΕ')} {call}"
                return [FlowNode(kind="call", text=[text], lines=[stmt.line])]
            case n.If():
                return [self.if_(stmt)]
            case n.Select():
                return self.select(stmt)
            case n.While():
                return [self.loop("while", stmt.condition, stmt.line, stmt.body)]
            case n.RepeatUntil():
                return [self.loop("until", stmt.condition, stmt.until_line, stmt.body)]
            case n.For():
                return self.for_(stmt)
        raise TypeError(f"no flowchart shape for {type(stmt).__name__}")

    def io(self, text: str, line: int) -> FlowNode:
        return FlowNode(kind="io", text=[text], lines=[line])

    def keyword(self, stmt: n.Stmt) -> str:
        """The output word as written: ψευδογλώσσα has Εμφάνισε, Εκτύπωσε and Γράψε."""
        if self.language == "glossa":
            return "ΓΡΑΨΕ"
        written = self.lines[stmt.line - 1][stmt.column - 1 : stmt.end_column - 1]
        return self.word(normalize(written))

    def if_(self, stmt: n.If) -> FlowNode:
        first = stmt.branches[0]
        if len(stmt.branches) == 1:
            return FlowNode(
                kind="if",
                text=[self.expr(first.condition)],
                lines=[first.line],
                body=self.block(first.body),
                otherwise=None if stmt.otherwise is None else self.block(stmt.otherwise),
            )
        cases = [
            FlowCase(condition=self.expr(b.condition), line=b.line, body=self.block(b.body))
            for b in stmt.branches
        ]
        return self.chain(cases, stmt.line, stmt.otherwise)

    def select(self, stmt: n.Select) -> list[FlowNode]:
        """ΕΠΙΛΕΞΕ as the row of diamonds the textbook draws for πολλαπλές επιλογές (Σχ. 2.4).
        With only ΠΕΡΙΠΤΩΣΗ ΑΛΛΙΩΣ there is nothing to ask: its block always runs."""
        if not stmt.cases:
            return self.block(stmt.otherwise or [])
        subject = self.expr(stmt.subject, _BINARY["="] + 1)
        cases = [
            FlowCase(
                condition=self.case_condition(subject, case.conditions),
                line=case.line,
                body=self.block(case.body),
            )
            for case in stmt.cases
        ]
        return [self.chain(cases, stmt.line, stmt.otherwise)]

    def chain(self, cases: list[FlowCase], line: int, otherwise: list[n.Stmt] | None) -> FlowNode:
        return FlowNode(
            kind="chain",
            text=[],
            lines=[line],
            cases=cases,
            otherwise=None if otherwise is None else self.block(otherwise),
        )

    def case_condition(self, subject: str, conditions: list[n.CaseCondition]) -> str:
        """ΠΕΡΙΠΤΩΣΗ 1, 3..5, < 0 as the condition it stands for."""
        parts: list[str] = []
        for cond in conditions:
            match cond:
                case n.CaseValue():
                    parts.append(f"{subject} = {self.expr(cond.value, _BINARY['='] + 1)}")
                case n.CaseCompare():
                    op = _SYMBOLS.get(cond.op, cond.op)
                    parts.append(f"{subject} {op} {self.expr(cond.value, _BINARY['='] + 1)}")
                case n.CaseRange():
                    low = self.expr(cond.low, _BINARY["="] + 1)
                    high = self.expr(cond.high, _BINARY["="] + 1)
                    range_ = f"{subject} ≥ {low} {self.word('ΚΑΙ')} {subject} ≤ {high}"
                    parts.append(f"({range_})" if len(conditions) > 1 else range_)
        return f" {self.word('Η')} ".join(parts)

    def loop(self, kind: FlowKind, condition: n.Expr, line: int, body: list[n.Stmt]) -> FlowNode:
        return FlowNode(kind=kind, text=[self.expr(condition)], lines=[line], body=self.block(body))

    def for_(self, stmt: n.For) -> list[FlowNode]:
        """ΓΙΑ i ΑΠΟ α ΜΕΧΡΙ β ΜΕ_ΒΗΜΑ γ as Σχ. 2.6 draws it: i ← α, then while i ≤ β
        (i ≥ β when γ is negative), the body, then i ← i + γ."""
        counter = stmt.counter.name
        start = FlowNode(
            kind="process",
            text=[f"{counter} {ARROW} {self.expr(stmt.start)}"],
            lines=[stmt.line],
        )
        end = self.expr(stmt.end, _BINARY["<="] + 1)
        sign = 1 if stmt.step is None else self.sign(stmt.step)
        if sign > 0:
            condition = f"{counter} ≤ {end}"
        elif sign < 0:
            condition = f"{counter} ≥ {end}"
        else:
            # A step whose sign the chart can't know (a variable): both cases, as ΓΙΑ runs.
            step = self.expr(stmt.step, _BINARY["<"] + 1)  # type: ignore[arg-type]
            and_, or_ = self.word("ΚΑΙ"), self.word("Η")
            condition = (
                f"({step} > 0 {and_} {counter} ≤ {end}) {or_} ({step} < 0 {and_} {counter} ≥ {end})"
            )
        body = self.block(stmt.body)
        increment = FlowNode(kind="process", text=[self.increment(stmt)], lines=[stmt.line])
        if body and body[-1].kind == "process":
            body[-1].text.extend(increment.text)
            body[-1].lines.extend(increment.lines)
        else:
            body.append(increment)
        loop = FlowNode(kind="while", text=[condition], lines=[stmt.line], body=body)
        return [start, loop]

    def increment(self, stmt: n.For) -> str:
        counter = stmt.counter.name
        step = stmt.step
        if step is None:
            return f"{counter} {ARROW} {counter} + 1"
        if isinstance(step, n.Unary) and step.op == "-":
            return f"{counter} {ARROW} {counter} - {self.expr(step.operand, _BINARY['-'] + 1)}"
        return f"{counter} {ARROW} {counter} + {self.expr(step, _BINARY['+'] + 1)}"

    def sign(self, step: n.Expr) -> int:
        """+1 or -1 when the step's sign is known before the run (a number, a constant), else 0."""
        match step:
            case n.Literal(value=bool()):
                return 0
            case n.Literal(value=int() | float() as value):
                return (value > 0) - (value < 0)
            case n.Unary(op="-"):
                return -self.sign(step.operand)
            case n.Unary(op="+"):
                return self.sign(step.operand)
            case n.Name() if step.key in self.constants:
                value = self.constants.pop(step.key)  # a constant defined by itself can't loop
                try:
                    return self.sign(value)
                finally:
                    self.constants[step.key] = value
        return 0

    # Expressions

    def expr(self, expr: n.Expr, at_least: int = 0) -> str:
        """The expression as text, in parentheses if its precedence is below `at_least`."""
        text, level = self.printed(expr)
        return f"({text})" if level < at_least else text

    def printed(self, expr: n.Expr) -> tuple[str, int]:
        match expr:
            case n.Literal():
                return self.literal(expr.value), _VALUE
            case n.Name():
                return expr.name, _VALUE
            case n.Index():
                return f"{expr.name}[{', '.join(self.expr(i) for i in expr.indices)}]", _VALUE
            case n.Call():
                return f"{expr.name}({', '.join(self.expr(a) for a in expr.args)})", _VALUE
            case n.Unary(op="ΟΧΙ"):
                # ΟΧΙ (a = 5): it applies to the whole comparison, which the parentheses show.
                at_least = _VALUE if isinstance(expr.operand, n.Binary) else _NOT
                return f"{self.word('ΟΧΙ')} {self.expr(expr.operand, at_least)}", _NOT
            case n.Unary():
                # -(2 ^ 2): the parentheses aren't needed, but -2 ^ 2 reads as (-2) ^ 2.
                operand = self.expr(
                    expr.operand, _VALUE if isinstance(expr.operand, n.Binary) else _SIGN
                )
                return f"{expr.op}{operand}", _SIGN
            case n.Binary():
                level = _BINARY[expr.op]
                op = _SYMBOLS.get(expr.op, expr.op)
                if expr.op in ("Η", "ΚΑΙ", "DIV", "MOD"):
                    op = self.word(expr.op)
                if expr.op == "^":
                    left = self.expr(expr.left, _VALUE)
                    signed = isinstance(expr.right, n.Unary)
                    right = self.expr(expr.right, _SIGN if signed else _VALUE)
                    return f"{left} ^ {right}", level
                # Comparisons don't chain, so either side above them; the others are
                # left-associative.
                left_min = level + 1 if level == _BINARY["="] else level
                left = self.expr(expr.left, left_min)
                right = self.expr(expr.right, level + 1)
                return f"{left} {op} {right}", level
        raise TypeError(f"no text for {type(expr).__name__}")

    def literal(self, value: int | float | str | bool) -> str:
        if isinstance(value, bool):
            return self.word("ΑΛΗΘΗΣ" if value else "ΨΕΥΔΗΣ")
        if isinstance(value, str):
            quote = '"' if "'" in value else "'"
            return f"{quote}{value}{quote}"
        if isinstance(value, float):
            text = repr(value)
            if "e" in text or "E" in text:
                text = f"{value:.15f}".rstrip("0")
                if text.endswith("."):
                    text += "0"
            return text
        return str(value)
