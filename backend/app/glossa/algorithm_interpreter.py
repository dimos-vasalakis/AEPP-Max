"""Runs ψευδογλώσσα algorithms (algorithm_parser.py) on the ΓΛΩΣΣΑ interpreter.

What differs from ΓΛΩΣΣΑ (docs/glossa.md, "Αλγόριθμος (ψευδογλώσσα)"):
- Nothing is declared. A variable holds whatever value it was last given, and
  Διάβασε takes the type of what was typed (12 → integer, 2.5 → real).
- Arrays have no size: an element exists once it gets a value. Indices start at 1.
- The first algorithm reads its Δεδομένα as input before its first statement,
  and shows its Αποτελέσματα at the end, on one line, as Εμφάνισε would.
- Κάλεσε Χ(...) passes the Δεδομένα in and, after it returns, copies each
  Αποτέλεσμα back to the variable given in its place. Χ(...) inside an
  expression takes the Δεδομένα only and is the value of its one Αποτέλεσμα.
"""

from dataclasses import dataclass, field

from app.glossa import nodes as n
from app.glossa.autofill import Autofill
from app.glossa.interpreter import (
    INTEGER_INPUT,
    MAX_ARRAY_CELLS,
    REAL_INPUT,
    UNSET,
    Value,
    _error,
    _Frame,
    _Machine,
    integer_input,
    real_input,
    run_machine,
    same_value,
    type_of,
)
from app.glossa.lexer import normalize
from app.glossa.result import RunLimits, RunResult, Variable

Position = tuple[int, ...]


@dataclass
class _Grid:
    """A ψευδογλώσσα array: never declared, so it has no size."""

    name: str
    cells: dict[Position, Value] = field(default_factory=dict)

    def label(self, at: Position) -> str:
        return _label(self.name, at)


def _label(name: str, at: Position) -> str:
    return f"{name}[{', '.join(map(str, at))}]"


@dataclass
class _Back:
    """Where an Αποτέλεσμα goes after Κάλεσε: the variable (or whole array) or
    element given in its place, with the element's position taken before the call."""

    param: n.Name
    arg: n.Name | n.Index
    at: Position | None = None


def execute_algorithms(
    main: n.Algorithm, inputs: list[str], *, limits: RunLimits, trace: bool, autofill: bool = False
) -> RunResult:
    """Run the first algorithm; the same contract as interpreter.execute."""
    return run_machine(
        _AlgorithmMachine(
            main, inputs, limits, trace, Autofill(main, keeps_text) if autofill else None
        )
    )


def keeps_text(text: str) -> bool:
    """Whether Διάβασε keeps `text` as text: not a number or ΑΛΗΘΗΣ/ΨΕΥΔΗΣ (`read`)."""
    plain = text.strip()
    return not (
        INTEGER_INPUT.fullmatch(plain)
        or REAL_INPUT.fullmatch(plain.replace(",", "."))
        or normalize(plain) in ("ΑΛΗΘΗΣ", "ΨΕΥΔΗΣ")
    )


class _AlgorithmMachine(_Machine):
    def __init__(
        self,
        main: n.Algorithm,
        inputs: list[str],
        limits: RunLimits,
        trace: bool,
        autofill: Autofill | None = None,
    ):
        super().__init__(main, inputs, limits, trace, autofill)  # type: ignore[arg-type]
        self.main = main
        # Array cells copied into the calls still running: a deep recursion that passes a
        # big array along would otherwise hold a copy per level (memory, not steps).
        self.copied_cells = 0
        # The first algorithm may call itself too (the textbook's recursive Παραγοντικό).
        self.subprograms = {a.key: a for a in (main, *main.subprograms)}  # type: ignore[misc]

    def run(self) -> None:
        main = self.main
        frame = self.frame(main)
        self.stack.append(frame)
        if main.data:
            self.tick(main.data[0], frame)
            self.line_open = False  # as after Διάβασε
            for name in main.data:
                if name.key in main.arrays:
                    raise _error(
                        name,
                        f"Ο πίνακας {name.name} δεν διαβάζεται ολόκληρος από τα Δεδομένα. "
                        f"Διάβασε τα στοιχεία του ένα ένα (Διάβασε {name.name}[i] μέσα σε "
                        "ένα Για), ή δώσ' τον από άλλον αλγόριθμο με Κάλεσε.",
                    )
                self.store(name, self.read(name, frame), frame)
        self.block(main.body, frame)
        if main.results:
            self.tick(main.results[0], frame)
            values: list[Value] = []
            for name in main.results:
                slot = frame.values.get(name.key, UNSET)
                if isinstance(slot, _Grid):
                    values.extend(slot.cells[at] for at in sorted(slot.cells))
                else:
                    values.append(self.eval(name, frame))
            self.write(values)

    # Statements

    def statement(self, stmt: n.Stmt, frame: _Frame) -> None:
        if isinstance(stmt, n.Swap):
            self.tick(stmt, frame)
            # Both places first: in «Αντιμετάθεσε i, Π[i]» the element is Π[i] for i's old value.
            at_first = self.locate(stmt.first, frame)
            at_second = self.locate(stmt.second, frame)
            first = self.value_at(stmt.first, at_first, frame)
            second = self.value_at(stmt.second, at_second, frame)
            self.store(stmt.first, second, frame, at_first)
            self.store(stmt.second, first, frame, at_second)
            return
        super().statement(stmt, frame)

    def read(self, target: n.Target, frame: _Frame) -> Value:
        """No declared type: the value is what the typed text looks like."""
        text = self.next_text(target, frame)
        # The same test autofill uses, so it never offers a text this reads as something else.
        if keeps_text(text):
            return text
        plain = text.strip()
        if INTEGER_INPUT.fullmatch(plain):
            return integer_input(plain, target)
        decimal = plain.replace(",", ".")  # 2,5 as Greeks write it
        if REAL_INPUT.fullmatch(decimal):
            return real_input(decimal, target)
        return normalize(plain) == "ΑΛΗΘΗΣ"  # keeps_text: ΑΛΗΘΗΣ or ΨΕΥΔΗΣ

    # Calls

    def call(  # type: ignore[override]
        self, sub: n.Algorithm, args: list[n.Expr], node: n.Node, caller: _Frame
    ) -> Value | None:
        self.check_depth(sub, node)
        frame = self.frame(sub)
        in_expression = isinstance(node, n.Call)
        back: list[_Back] = []
        copied = 0
        try:
            # The checker matched the arguments: the Δεδομένα, then (after Κάλεσε only)
            # the Αποτελέσματα.
            for i, (param, arg) in enumerate(zip(sub.params, args, strict=False)):
                # Once, for both ways: the index may be a call that reads a value.
                at = self.position(arg, caller) if isinstance(arg, n.Index) else None
                if i < len(sub.data):
                    copied += self.pass_in(param, arg, at, frame, caller, in_expression)
                if not in_expression and sub.is_result(param.key):
                    if isinstance(arg, n.Name | n.Index):
                        back.append(_Back(param, arg, at))
            self.run_body(sub, frame)
        finally:
            self.copied_cells -= copied

        if in_expression:
            result = sub.results[0]
            value = frame.values.get(result.key, UNSET)
            if value is UNSET:
                raise _error(
                    node,
                    f"Ο αλγόριθμος {sub.name} τελείωσε χωρίς να πάρει τιμή "
                    f"το αποτέλεσμά του, {result.name}.",
                )
            return value  # type: ignore[return-value]
        for target in back:
            self.give_back(target, frame, caller)
        return None

    def pass_in(
        self,
        param: n.Name,
        arg: n.Expr,
        at: Position | None,
        frame: _Frame,
        caller: _Frame,
        in_expression: bool,
    ) -> int:
        """A Δεδομένο gets the argument's value; an array goes in as a copy. After Κάλεσε
        a variable (or element) with no value yet goes in without one: it may be getting
        it there. `at`: the element's position. Returns the number of array cells copied."""
        value: Value
        if isinstance(arg, n.Name):
            slot = caller.values.get(arg.key, UNSET)
            if isinstance(slot, _Grid):
                size = len(slot.cells)
                if self.copied_cells + size > MAX_ARRAY_CELLS:
                    raise _error(
                        arg,
                        f"Πάρα πολλά αντίγραφα του πίνακα {arg.name} σε κλήσεις που δεν έχουν "
                        "τελειώσει. Μήπως η αναδρομή πηγαίνει πολύ βαθιά;",
                    )
                self.copied_cells += size
                self.charge(len(slot.cells))
                frame.values[param.key] = _Grid(param.name, dict(slot.cells))
                frame.copied[param.name] = slot.name
                return size
            if slot is UNSET:
                if in_expression and arg.key not in caller.unit.arrays:
                    self.eval(arg, caller)  # its error
                return 0
            value = slot  # type: ignore[assignment]
        elif isinstance(arg, n.Index):
            assert at is not None
            grid = caller.values.get(arg.key)
            if not in_expression and not (isinstance(grid, _Grid) and at in grid.cells):
                return 0
            value = self.value_at(arg, at, caller)
        else:
            value = self.eval(arg, caller)
        frame.values[param.key] = value
        frame.names[param.key] = param.name
        return 0

    def give_back(self, target: _Back, frame: _Frame, caller: _Frame) -> None:
        """After Κάλεσε: an Αποτέλεσμα to the variable given in its place."""
        value = frame.values.get(target.param.key, UNSET)
        arg = target.arg
        if value is UNSET:
            return  # it never got a value: the caller's variable keeps its own
        if target.at is not None:
            grid = caller.values.get(arg.key)
            if isinstance(grid, _Grid) and same_value(grid.cells.get(target.at), value):
                return  # unchanged: nothing for the trace
            self.put(caller, arg, target.at, value)  # type: ignore[arg-type]
        elif isinstance(value, _Grid):
            # Element by element, as for a variable: one it never set keeps the caller's value.
            grid = caller.values.get(arg.key)
            if not isinstance(grid, _Grid):
                grid = caller.values[arg.key] = _Grid(arg.name)  # type: ignore[assignment]
            for at, cell in value.cells.items():
                if not same_value(grid.cells.get(at), cell):
                    self.put(caller, arg, at, cell)
        elif not same_value(caller.values.get(arg.key), value):  # type: ignore[arg-type]
            self.store(arg, value, caller)  # type: ignore[arg-type]

    # Variables

    def fill(self, variable: Variable, value: object, budget: list[int]) -> None:
        if isinstance(value, _Grid):
            variable.dims = []  # no size: only the elements that have a value
            cells = ((value.label(at), value.cells[at]) for at in sorted(value.cells))
            self.fill_cells(variable, cells, budget)
        else:
            super().fill(variable, value, budget)

    def position(self, ref: n.Index, frame: _Frame) -> Position:
        at = []
        for expr in ref.indices:
            index = self.eval(expr, frame)
            if type_of(index) != "ΑΚΕΡΑΙΑ":
                raise _error(expr, f"Ο δείκτης του πίνακα {ref.name} πρέπει να είναι ακέραιος.")
            if index < 1:  # type: ignore[operator]
                raise _error(
                    expr, f"Ο δείκτης {index} του πίνακα {ref.name} πρέπει να είναι από 1 και πάνω."
                )
            at.append(index)
        return tuple(at)  # type: ignore[arg-type]

    def put(self, frame: _Frame, ref: n.Target, at: Position, value: Value) -> None:
        """Set an element, making the array on its first one."""
        grid = frame.values.get(ref.key)
        if not isinstance(grid, _Grid):
            grid = _Grid(ref.name)
            frame.values[ref.key] = grid  # type: ignore[assignment]
        if at not in grid.cells and len(grid.cells) >= MAX_ARRAY_CELLS:
            raise _error(ref, f"Ο πίνακας {grid.name} είναι πολύ μεγάλος.")
        grid.cells[at] = value
        self.note(grid.label(at), value)

    def locate(self, target: n.Target, frame: _Frame) -> Position | None:
        return self.position(target, frame) if isinstance(target, n.Index) else None

    def store(
        self, target: n.Target, value: Value, frame: _Frame, at: Position | None = None
    ) -> None:
        if isinstance(target, n.Index):
            self.put(frame, target, at or self.position(target, frame), value)
            return
        frame.values[target.key] = value
        self.note(frame.names.setdefault(target.key, target.name), value)

    def eval(self, expr: n.Expr, frame: _Frame) -> Value:
        if isinstance(expr, n.Name):
            value = frame.values.get(expr.key, UNSET)
            if value is UNSET:
                raise _error(expr, f"Η μεταβλητή {expr.name} δεν έχει πάρει τιμή.")
            assert not isinstance(value, _Grid)  # the checker allows whole arrays only as arguments
            return value  # type: ignore[return-value]
        if isinstance(expr, n.Index):
            return self.value_at(expr, self.position(expr, frame), frame)
        return super().eval(expr, frame)

    def value_at(self, ref: n.Target, at: Position | None, frame: _Frame) -> Value:
        """The value of `ref`, whose position (an element's) is already known."""
        if at is None:
            return self.eval(ref, frame)
        grid = frame.values.get(ref.key)
        if not isinstance(grid, _Grid) or at not in grid.cells:
            raise _error(ref, f"Το στοιχείο {_label(ref.name, at)} δεν έχει πάρει τιμή.")
        return grid.cells[at]
