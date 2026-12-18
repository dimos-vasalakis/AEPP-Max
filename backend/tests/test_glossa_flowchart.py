"""Διάγραμμα ροής (glossa/flowchart.py). The expected charts are the textbook's
(Σχ. 2.1–2.6 of «Ανάπτυξη Εφαρμογών σε Προγραμματιστικό Περιβάλλον») and the
2022 exam's model answer (Β2α), written as the structure the IDE draws."""

from dataclasses import asdict
from typing import Any

from app.glossa import ErrorInfo, Flowchart, flowchart
from app.glossa.flowchart import MAX_NESTING


def chart(source: str, language: str = "glossa") -> Flowchart:
    result = flowchart(source, language)  # type: ignore[arg-type]
    assert isinstance(result, Flowchart), result
    return result


def program(body: str, declarations: str = "ΑΚΕΡΑΙΕΣ: a, b, c, i, s, x") -> str:
    return f"ΠΡΟΓΡΑΜΜΑ Τ\nΜΕΤΑΒΛΗΤΕΣ\n{declarations}\nΑΡΧΗ\n{body}\nΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ\n"


def shapes(nodes: list[Any]) -> list[Any]:
    """The chart without line numbers: (kind, text) plus what branches off."""
    out: list[Any] = []
    for node in nodes:
        node = node if isinstance(node, dict) else asdict(node)
        item: list[Any] = [node["kind"], node["text"]]
        if node["kind"] in ("if", "while", "until"):
            item.append(shapes(node["body"]))
        if node["kind"] == "if":
            item.append(None if node["otherwise"] is None else shapes(node["otherwise"]))
        if node["kind"] == "chain":
            item.append([(c["condition"], shapes(c["body"])) for c in node["cases"]])
            item.append(None if node["otherwise"] is None else shapes(node["otherwise"]))
        out.append(tuple(item))
    return out


def main(source: str, language: str = "glossa") -> list[Any]:
    return shapes(chart(source, language).units[0].body)


def test_sequence_input_and_output_as_fig_2_1() -> None:
    assert main(program("ΔΙΑΒΑΣΕ a, b\nc <- a + b\nΓΡΑΨΕ c")) == [
        ("io", ["ΔΙΑΒΑΣΕ a, b"]),
        ("process", ["c ← a + b"]),
        ("io", ["ΓΡΑΨΕ c"]),
    ]


def test_assignments_in_a_row_share_one_rectangle() -> None:
    nodes = chart(program("a <- 1\nb <- 2\nΓΡΑΨΕ a\nc <- 3")).units[0].body
    assert [(n.kind, n.text, n.lines) for n in nodes] == [
        ("process", ["a ← 1", "b ← 2"], [5, 6]),
        ("io", ["ΓΡΑΨΕ a"], [7]),
        ("process", ["c ← 3"], [8]),
    ]


def test_if_without_else_as_fig_2_2() -> None:
    source = program("ΔΙΑΒΑΣΕ a\nΑΝ a < 0 ΤΟΤΕ\na <- a * (-1)\nΤΕΛΟΣ_ΑΝ\nΓΡΑΨΕ a")
    assert main(source) == [
        ("io", ["ΔΙΑΒΑΣΕ a"]),
        ("if", ["a < 0"], [("process", ["a ← a * -1"])], None),
        ("io", ["ΓΡΑΨΕ a"]),
    ]


def test_if_else_as_fig_2_3() -> None:
    source = program("ΑΝ a < b ΤΟΤΕ\nc <- a + b\nΑΛΛΙΩΣ\nc <- a * b\nΤΕΛΟΣ_ΑΝ")
    assert main(source) == [
        ("if", ["a < b"], [("process", ["c ← a + b"])], [("process", ["c ← a * b"])])
    ]


def test_else_if_is_a_row_of_diamonds_as_fig_2_4() -> None:
    source = program(
        "ΑΝ a = 1 ΤΟΤΕ\nΓΡΑΨΕ 'Α'\nΑΛΛΙΩΣ_ΑΝ a = 2 ΤΟΤΕ\nΓΡΑΨΕ 'Β'\n"
        "ΑΛΛΙΩΣ_ΑΝ a = 3 ΤΟΤΕ\nΓΡΑΨΕ 'Γ'\nΑΛΛΙΩΣ\nΓΡΑΨΕ 'Άγνωστος'\nΤΕΛΟΣ_ΑΝ"
    )
    assert main(source) == [
        (
            "chain",
            [],
            [
                ("a = 1", [("io", ["ΓΡΑΨΕ 'Α'"])]),
                ("a = 2", [("io", ["ΓΡΑΨΕ 'Β'"])]),
                ("a = 3", [("io", ["ΓΡΑΨΕ 'Γ'"])]),
            ],
            [("io", ["ΓΡΑΨΕ 'Άγνωστος'"])],
        )
    ]


def test_nested_ifs_as_fig_2_5() -> None:
    source = program(
        "ΑΝ a < 80 ΤΟΤΕ\nΑΝ b < 170 ΤΟΤΕ\nΓΡΑΨΕ 'ελαφρύς-κοντός'\nΑΛΛΙΩΣ\n"
        "ΓΡΑΨΕ 'ελαφρύς-ψηλός'\nΤΕΛΟΣ_ΑΝ\nΑΛΛΙΩΣ\nΓΡΑΨΕ 'βαρύς'\nΤΕΛΟΣ_ΑΝ"
    )
    light = [("io", ["ΓΡΑΨΕ 'ελαφρύς-κοντός'"])], [("io", ["ΓΡΑΨΕ 'ελαφρύς-ψηλός'"])]
    inner = ("if", ["b < 170"], *light)
    assert main(source) == [("if", ["a < 80"], [inner], [("io", ["ΓΡΑΨΕ 'βαρύς'"])])]


def test_for_is_drawn_as_the_while_it_stands_for_as_fig_2_6() -> None:
    source = program("s <- 0\nΓΙΑ i ΑΠΟ 1 ΜΕΧΡΙ 100\ns <- s + i\nΤΕΛΟΣ_ΕΠΑΝΑΛΗΨΗΣ\nΓΡΑΨΕ s")
    assert main(source) == [
        ("process", ["s ← 0", "i ← 1"]),
        ("while", ["i ≤ 100"], [("process", ["s ← s + i", "i ← i + 1"])]),
        ("io", ["ΓΡΑΨΕ s"]),
    ]


def test_for_with_a_negative_step_compares_with_at_least() -> None:
    source = program("ΓΙΑ i ΑΠΟ 10 ΜΕΧΡΙ a + 1 ΜΕ_ΒΗΜΑ -2\nΓΡΑΨΕ i\nΤΕΛΟΣ_ΕΠΑΝΑΛΗΨΗΣ")
    assert main(source) == [
        ("process", ["i ← 10"]),
        ("while", ["i ≥ a + 1"], [("io", ["ΓΡΑΨΕ i"]), ("process", ["i ← i - 2"])]),
    ]


def test_for_with_a_constant_step_knows_its_sign() -> None:
    source = (
        "ΠΡΟΓΡΑΜΜΑ Τ\nΣΤΑΘΕΡΕΣ\nΒ = -1\nΜΕΤΑΒΛΗΤΕΣ\nΑΚΕΡΑΙΕΣ: i\nΑΡΧΗ\n"
        "ΓΙΑ i ΑΠΟ 5 ΜΕΧΡΙ 1 ΜΕ_ΒΗΜΑ Β\nΓΡΑΨΕ i\nΤΕΛΟΣ_ΕΠΑΝΑΛΗΨΗΣ\nΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ\n"
    )
    assert main(source)[1][1] == ["i ≥ 1"]


def test_for_with_a_variable_step_tests_both_signs() -> None:
    source = program("ΓΙΑ i ΑΠΟ 1 ΜΕΧΡΙ 9 ΜΕ_ΒΗΜΑ a\nΓΡΑΨΕ i\nΤΕΛΟΣ_ΕΠΑΝΑΛΗΨΗΣ")
    assert main(source)[1][:2] == ("while", ["(a > 0 ΚΑΙ i ≤ 9) Ή (a < 0 ΚΑΙ i ≥ 9)"])
    assert main(source)[1][2][-1] == ("process", ["i ← i + a"])


def test_repeat_until_puts_the_diamond_after_the_body_as_the_2022_answer() -> None:
    source = program(
        "s <- 0\nΔΙΑΒΑΣΕ x\nΑΝ x > 0 ΤΟΤΕ\nΑΡΧΗ_ΕΠΑΝΑΛΗΨΗΣ\ns <- s + x\nΔΙΑΒΑΣΕ x\n"
        "ΜΕΧΡΙΣ_ΟΤΟΥ x <= 0\nΤΕΛΟΣ_ΑΝ"
    )
    loop = ("until", ["x ≤ 0"], [("process", ["s ← s + x"]), ("io", ["ΔΙΑΒΑΣΕ x"])])
    assert main(source) == [
        ("process", ["s ← 0"]),
        ("io", ["ΔΙΑΒΑΣΕ x"]),
        ("if", ["x > 0"], [loop], None),
    ]


def test_until_points_at_the_line_of_mexris_otou() -> None:
    source = program("ΑΡΧΗ_ΕΠΑΝΑΛΗΨΗΣ\nΔΙΑΒΑΣΕ x\nΜΕΧΡΙΣ_ΟΤΟΥ x > 0")
    assert chart(source).units[0].body[0].lines == [7]


def test_select_is_a_row_of_conditions() -> None:
    source = program(
        "ΕΠΙΛΕΞΕ x + 1\nΠΕΡΙΠΤΩΣΗ 1, 3..5\nΓΡΑΨΕ 'α'\nΠΕΡΙΠΤΩΣΗ < 0\nΓΡΑΨΕ 'β'\n"
        "ΠΕΡΙΠΤΩΣΗ ΑΛΛΙΩΣ\nΓΡΑΨΕ 'γ'\nΤΕΛΟΣ_ΕΠΙΛΟΓΩΝ"
    )
    assert main(source) == [
        (
            "chain",
            [],
            [
                ("x + 1 = 1 Ή (x + 1 ≥ 3 ΚΑΙ x + 1 ≤ 5)", [("io", ["ΓΡΑΨΕ 'α'"])]),
                ("x + 1 < 0", [("io", ["ΓΡΑΨΕ 'β'"])]),
            ],
            [("io", ["ΓΡΑΨΕ 'γ'"])],
        )
    ]


def test_expressions_keep_their_meaning() -> None:
    source = program(
        "x <- (a + b) * c - (a - (b - c))\nx <- -(2 ^ 2) + 2 ^ -1\n"
        "ΑΝ ΟΧΙ (a > 0 Ή b > 0) ΚΑΙ c <> 3 ΤΟΤΕ\nx <- a DIV 2 MOD 3\nΤΕΛΟΣ_ΑΝ",
        "ΑΚΕΡΑΙΕΣ: a, b, c\nΠΡΑΓΜΑΤΙΚΕΣ: x",
    )
    assert main(source) == [
        ("process", ["x ← (a + b) * c - (a - (b - c))", "x ← -(2 ^ 2) + 2 ^ -1"]),
        ("if", ["ΟΧΙ (a > 0 Ή b > 0) ΚΑΙ c ≠ 3"], [("process", ["x ← a DIV 2 MOD 3"])], None),
    ]


def test_literals_and_calls() -> None:
    source = program(
        "x <- 1.70\nΓΡΑΨΕ \"Δώσε 'x'\", Α_Τ(-3)\nb <- ΑΛΗΘΗΣ",
        "ΠΡΑΓΜΑΤΙΚΕΣ: x\nΛΟΓΙΚΕΣ: b",
    )
    assert main(source) == [
        ("process", ["x ← 1.7"]),
        ("io", ["ΓΡΑΨΕ \"Δώσε 'x'\", Α_Τ(-3)"]),
        ("process", ["b ← ΑΛΗΘΗΣ"]),
    ]


def test_subprograms_get_charts_of_their_own() -> None:
    source = (
        "ΠΡΟΓΡΑΜΜΑ Τ\nΜΕΤΑΒΛΗΤΕΣ\nΑΚΕΡΑΙΕΣ: a\nΑΡΧΗ\nΚΑΛΕΣΕ Δ(a)\nΓΡΑΨΕ Μ(a, 2)\n"
        "ΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ\n"
        "ΔΙΑΔΙΚΑΣΙΑ Δ(κ)\nΜΕΤΑΒΛΗΤΕΣ\nΑΚΕΡΑΙΕΣ: κ\nΑΡΧΗ\nκ <- 1\nΤΕΛΟΣ_ΔΙΑΔΙΚΑΣΙΑΣ\n"
        "ΣΥΝΑΡΤΗΣΗ Μ(α, β): ΑΚΕΡΑΙΑ\nΜΕΤΑΒΛΗΤΕΣ\nΑΚΕΡΑΙΕΣ: α, β\nΑΡΧΗ\nΜ <- α + β\n"
        "ΤΕΛΟΣ_ΣΥΝΑΡΤΗΣΗΣ\n"
    )
    result = chart(source)
    assert [u.title for u in result.units] == [
        "ΠΡΟΓΡΑΜΜΑ Τ",
        "ΔΙΑΔΙΚΑΣΙΑ Δ(κ)",
        "ΣΥΝΑΡΤΗΣΗ Μ(α, β): ΑΚΕΡΑΙΑ",
    ]
    assert shapes(result.units[0].body) == [("call", ["ΚΑΛΕΣΕ Δ(a)"]), ("io", ["ΓΡΑΨΕ Μ(a, 2)"])]
    assert shapes(result.units[2].body) == [("process", ["Μ ← α + β"])]


def test_pseudocode_writes_words_as_the_textbook() -> None:
    source = (
        "Αλγόριθμος Παράδειγμα\nΔεδομένα // a //\nΑν a < 0 και όχι (a = -5) τότε\n"
        "  a ← a * (-1)\nΤέλος_αν\nΕκτύπωσε a\nΕμφάνισε a\nΤέλος Παράδειγμα\n"
    )
    result = chart(source, "pseudocode")
    assert result.units[0].title == "Αλγόριθμος Παράδειγμα"
    assert shapes(result.units[0].body) == [
        ("io", ["Δεδομένα // a //"]),
        ("if", ["a < 0 και όχι (a = -5)"], [("process", ["a ← a * -1"])], None),
        ("io", ["Εκτύπωσε a"]),
        ("io", ["Εμφάνισε a"]),
    ]


def test_a_program_with_an_error_has_no_chart() -> None:
    result = flowchart(program("ΓΡΑΨΕ y"))
    assert isinstance(result, ErrorInfo)
    assert result.line == 5


def test_every_algorithm_in_the_library_has_a_chart() -> None:
    from tests.test_algorithm_library import ALGORITHMS
    from tests.test_algorithm_library import program as library_program

    for item in ALGORITHMS:
        assert isinstance(flowchart(library_program(item)), Flowchart), item["title"]


def test_select_with_only_otherwise_is_its_block() -> None:
    source = program("ΕΠΙΛΕΞΕ x\nΠΕΡΙΠΤΩΣΗ ΑΛΛΙΩΣ\nΓΡΑΨΕ x\nΤΕΛΟΣ_ΕΠΙΛΟΓΩΝ\nx <- 1")
    assert main(source) == [("io", ["ΓΡΑΨΕ x"]), ("process", ["x ← 1"])]


def test_output_word_comes_from_its_own_line_past_odd_breaks() -> None:
    source = "Αλγόριθμος Α\nx ← 1 ! σχόλιο\x0cσυνέχεια\u2028πάλι\nΕμφάνισε x\nΤέλος Α\n"
    assert main(source, "pseudocode")[-1] == ("io", ["Εμφάνισε x"])


def test_nesting_too_deep_for_a_chart_is_an_error() -> None:
    depth = MAX_NESTING + 1
    body = "ΑΝ x > 0 ΤΟΤΕ\n" * depth + "x <- 1\n" + "ΤΕΛΟΣ_ΑΝ\n" * depth
    result = flowchart(program(body))
    assert isinstance(result, ErrorInfo)
    assert "φωλιασμένα" in result.message
    assert isinstance(
        flowchart(program(body.replace("ΑΝ x > 0 ΤΟΤΕ\n", "", 2).replace("ΤΕΛΟΣ_ΑΝ\n", "", 2))),
        Flowchart,
    )
