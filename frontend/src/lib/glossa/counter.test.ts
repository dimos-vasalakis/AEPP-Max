import { EditorSelection, EditorState, type Extension, Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { glossaAutocase } from "./autocase";
import { forCounter, glossaCounter, latinCounter, renameInUnit } from "./counter";
import { editorLanguage } from "./editorLanguage";
import { glossaIndent } from "./indent";
import { glossa } from "./language";

describe("latinCounter", () => {
  it("maps a Greek letter to the Latin one on the same key", () => {
    expect(latinCounter("ι")).toBe("i");
    expect(latinCounter("ξ")).toBe("j");
    expect(latinCounter("κ")).toBe("k");
    expect(latinCounter("η")).toBe("h");
    expect(latinCounter("ί")).toBe("i");
    expect(latinCounter("Ι")).toBe("I");
  });

  it("leaves Latin letters and longer names alone", () => {
    expect(latinCounter("i")).toBeNull();
    expect(latinCounter("θεση")).toBeNull();
    expect(latinCounter("ι1")).toBeNull();
  });
});

describe("forCounter", () => {
  it("finds the name after ΓΙΑ, in any case", () => {
    expect(forCounter("  για ι απο 1 μεχρι 10")).toEqual({ from: 6, to: 7, name: "ι" });
    expect(forCounter("ΓΙΑ θεση ΑΠΟ 1")).toEqual({ from: 4, to: 8, name: "θεση" });
    expect(forCounter("ΓΡΑΨΕ ι")).toBeNull();
  });
});

describe("renameInUnit", () => {
  it("leaves the operator Η and the built-in Ε alone for a counter «η» or «ε»", () => {
    const doc = Text.of([
      "ΠΡΟΓΡΑΜΜΑ Α",
      "ΜΕΤΑΒΛΗΤΕΣ",
      "  ΑΚΕΡΑΙΕΣ: η, ε",
      "ΑΡΧΗ",
      "  ΓΙΑ η ΑΠΟ 1 ΜΕΧΡΙ 3",
      "    ΑΝ η > 1 Η η < 3 ΤΟΤΕ ΓΡΑΨΕ η",
      "  ΓΙΑ ε ΑΠΟ 1 ΜΕΧΡΙ 3",
      "    ΓΡΑΨΕ ε, Ε(1), ε (2)",
    ]);
    const rename = (n: number, name: string, to: string) =>
      EditorState.create({ doc }).update({ changes: renameInUnit(doc, n, name, to) }).state.doc.line(n + 1).text;
    expect(rename(5, "η", "h")).toBe("    ΑΝ h > 1 Η h < 3 ΤΟΤΕ ΓΡΑΨΕ h");
    expect(rename(7, "ε", "e")).toBe("    ΓΡΑΨΕ e, Ε(1), ε (2)");
  });

  it("renames the declaration and every use, not strings or comments", () => {
    const doc = Text.of([
      "ΠΡΟΓΡΑΜΜΑ Α",
      "ΜΕΤΑΒΛΗΤΕΣ",
      "  ΑΚΕΡΑΙΕΣ: ι, ν",
      "ΑΡΧΗ",
      "  ΓΙΑ ι ΑΠΟ 1 ΜΕΧΡΙ ν",
      "    ΓΡΑΨΕ 'ι =', Ι ! το ι",
      "  ΤΕΛΟΣ_ΕΠΑΝΑΛΗΨΗΣ",
      "ΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ",
      "ΔΙΑΔΙΚΑΣΙΑ Δ(ι)",
    ]);
    const changes = renameInUnit(doc, 5, "ι", "i");
    const renamed = EditorState.create({ doc }).update({ changes }).state.doc.toString();
    expect(renamed).toBe(
      [
        "ΠΡΟΓΡΑΜΜΑ Α",
        "ΜΕΤΑΒΛΗΤΕΣ",
        "  ΑΚΕΡΑΙΕΣ: i, ν",
        "ΑΡΧΗ",
        "  ΓΙΑ i ΑΠΟ 1 ΜΕΧΡΙ ν",
        "    ΓΡΑΨΕ 'ι =', i ! το ι",
        "  ΤΕΛΟΣ_ΕΠΑΝΑΛΗΨΗΣ",
        "ΤΕΛΟΣ_ΠΡΟΓΡΑΜΜΑΤΟΣ",
        "ΔΙΑΔΙΚΑΣΙΑ Δ(ι)",
      ].join("\n"),
    );
  });
});

function typing(doc: string, extra: Extension[] = []) {
  let state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(doc.length),
    extensions: [glossa, glossaIndent, glossaCounter, glossaAutocase, ...extra],
  });
  return {
    /** Move the cursor without typing, as a click or an arrow key does. */
    moveTo(pos: number, userEvent = "select.pointer") {
      state = state.update({ selection: { anchor: pos }, userEvent }).state;
      return state.doc.toString();
    },
    /** Insert a pair with the cursor between, as the editor does for «[». */
    pair(open: string, close: string) {
      const head = state.selection.main.head;
      state = state.update({
        changes: { from: head, insert: open + close },
        selection: { anchor: head + open.length },
        userEvent: "input.type",
      }).state;
      return state.doc.toString();
    },
    type(text: string) {
      for (const ch of text) {
        const head = state.selection.main.head;
        state = state.update({
          changes: { from: head, insert: ch },
          selection: { anchor: head + 1 },
          userEvent: "input.type",
        }).state;
      }
      return state.doc.toString();
    },
  };
}

describe("typing a ΓΙΑ", () => {
  const top = "ΠΡΟΓΡΑΜΜΑ Α\nΜΕΤΑΒΛΗΤΕΣ\n  ΑΚΕΡΑΙΕΣ: ι\nΑΡΧΗ\n  ";

  it("turns the counter Latin once it's finished, declaration included", () => {
    const t = typing(top);
    expect(t.type("για ι")).toBe(`${top}ΓΙΑ ι`);
    expect(t.type(" απο 1 μεχρι 10")).toBe(
      "ΠΡΟΓΡΑΜΜΑ Α\nΜΕΤΑΒΛΗΤΕΣ\n  ΑΚΕΡΑΙΕΣ: i\nΑΡΧΗ\n  ΓΙΑ i ΑΠΟ 1 ΜΕΧΡΙ 10",
    );
  });

  it("keeps «η» a name, not the operator Η", () => {
    expect(typing(top).type("για η απο 1")).toBe(`${top}ΓΙΑ h ΑΠΟ 1`);
  });

  it("renames a declared «η», which autocase capitalized as the operator", () => {
    const t = typing("ΠΡΟΓΡΑΜΜΑ Α\nΜΕΤΑΒΛΗΤΕΣ\n  ");
    t.type("ακεραιεσ: η, χ");
    expect(t.type("\nαρχη\nγια η απο 1 μεχρι 3 ")).toBe(
      "ΠΡΟΓΡΑΜΜΑ Α\nΜΕΤΑΒΛΗΤΕΣ\n  ΑΚΕΡΑΙΕΣ: h, χ\nΑΡΧΗ\nΓΙΑ h ΑΠΟ 1 ΜΕΧΡΙ 3 ",
    );
  });

  it("leaves longer Greek counters as they are", () => {
    expect(typing(top).type("για θεση απο 1")).toBe(`${top}ΓΙΑ θεση ΑΠΟ 1`);
  });

  it("turns a Greek ι in the loop's body into the counter", () => {
    const t = typing(top);
    t.type("για ι απο 1 μεχρι 10");
    const loop = "ΠΡΟΓΡΑΜΜΑ Α\nΜΕΤΑΒΛΗΤΕΣ\n  ΑΚΕΡΑΙΕΣ: i\nΑΡΧΗ\n  ΓΙΑ i ΑΠΟ 1 ΜΕΧΡΙ 10";
    expect(t.type("\n    γραψε ι, 'ι'")).toBe(`${loop}\n    ΓΡΑΨΕ i, 'ι'`);
  });

  it("keeps a Greek name that is a variable of its own", () => {
    const own = "ΠΡΟΓΡΑΜΜΑ Α\nΜΕΤΑΒΛΗΤΕΣ\n  ΑΚΕΡΑΙΕΣ: i, ι\nΑΡΧΗ\n  ΓΙΑ i ΑΠΟ 1 ΜΕΧΡΙ 10\n    ";
    expect(typing(own).type("ι <- 1")).toBe(`${own}ι <- 1`);
  });

  const loop = "ΠΡΟΓΡΑΜΜΑ Α\nΜΕΤΑΒΛΗΤΕΣ\n  ΑΚΕΡΑΙΕΣ: i\nΑΡΧΗ\n  ΓΙΑ i ΑΠΟ 1 ΜΕΧΡΙ 10";

  it("turns a Greek ι Latin when the cursor leaves it, with nothing typed after it", () => {
    const t = typing(top);
    t.type("για ι απο 1 μεχρι 10\n    γραψε ι");
    expect(t.moveTo(0)).toBe(`${loop}\n    ΓΡΑΨΕ i`);
  });

  it("does it after the loop too, and with the arrow keys", () => {
    const t = typing(top);
    t.type("για ι απο 1 μεχρι 10\n  τελος_επαναληψης\n  χ <- ι");
    expect(t.moveTo(5, "select")).toBe(`${loop}\n  ΤΕΛΟΣ_ΕΠΑΝΑΛΗΨΗΣ\n  χ <- i`);
  });

  it("does it inside brackets, where typing «]» only steps over the closed one", () => {
    const t = typing(top);
    t.type("για ι απο 1 μεχρι 10\n    Α");
    t.pair("[", "]");
    const text = t.type("ι");
    expect(t.moveTo(text.length, "input.type")).toBe(`${loop}\n    Α[i]`);
  });

  it("waits while the cursor is still on the word", () => {
    const t = typing(top);
    const text = t.type("για ι απο 1 μεχρι 10\n    γραψε ι");
    expect(t.moveTo(text.length - 1, "select")).toBe(`${loop}\n    ΓΡΑΨΕ ι`);
  });

  it("leaves a Greek letter alone where there is no Latin counter", () => {
    const t = typing(top);
    const text = t.type("γραψε ι");
    expect(t.moveTo(0)).toBe(text);
  });

  it("doesn't rewrite code it didn't just see typed, such as a pasted line", () => {
    const pasted = `${loop}\n    ΓΡΑΨΕ ι`;
    const t = typing(pasted);
    expect(t.moveTo(0)).toBe(pasted); // cursor starts after «ι», but nothing was typed
  });

  it("doesn't change a read-only editor (while the agent writes)", () => {
    const t = typing(top, [EditorState.readOnly.of(true)]);
    const text = t.type("για ι απο 1 μεχρι 10\n    γραψε ι");
    expect(t.moveTo(0)).toBe(text);
  });
});

describe("a counter on the key of another variable", () => {
  const type = (doc: string, at: number, text: string, language: "glossa" | "pseudocode") =>
    EditorState.create({
      doc,
      selection: EditorSelection.cursor(at),
      extensions: [editorLanguage.of(language), glossaCounter],
    })
      .update({
        changes: { from: at, insert: text },
        selection: EditorSelection.cursor(at + text.length),
        userEvent: "input.type",
      })
      .state.doc.toString();

  it("keeps its name in ψευδογλώσσα, where nothing is declared", () => {
    const doc = "Αλγόριθμος Α\nx ← 0\nΓια χ";
    expect(type(doc, doc.length, " ", "pseudocode")).toBe(`${doc} `);
    // A Latin counter already there is the one meant.
    const second = "Αλγόριθμος Α\nΓια i από 1 μέχρι 2\nΤέλος_επανάληψης\nΓια ι";
    expect(type(second, second.length, " ", "pseudocode")).toBe(`${second.slice(0, -1)}i `);
  });

  it("keeps its name in ΓΛΩΣΣΑ once both are in use", () => {
    const doc = "ΠΡΟΓΡΑΜΜΑ Α\nΜΕΤΑΒΛΗΤΕΣ\n  ΑΚΕΡΑΙΕΣ: χ, x\nΑΡΧΗ\n  ΓΙΑ χ ΑΠΟ 1 ΜΕΧΡΙ 1\n  x <- x + χ";
    const at = doc.indexOf("ΜΕΧΡΙ 1") + 7;
    expect(type(doc, at, "0", "glossa")).toBe(`${doc.slice(0, at)}0${doc.slice(at)}`);
  });

  it("becomes the declared Latin one when the Greek isn't declared, whatever else has its letter", () => {
    const start = (name: string, rest: string) =>
      `ΠΡΟΓΡΑΜΜΑ ${name}\nΜΕΤΑΒΛΗΤΕΣ\n  ΑΚΕΡΑΙΕΣ: k\nΑΡΧΗ\n${rest}  ΓΙΑ `;
    const named = start("Κ", "");
    expect(type(`${named}κ`, named.length + 1, " ", "glossa")).toBe(`${named}k `);
    const used = start("Α", "  κ <- 5\n");
    expect(type(`${used}κ`, used.length + 1, " ", "glossa")).toBe(`${used.replace("κ <-", "k <-")}k `);
    // A constant is a name of its own.
    const constant = "ΠΡΟΓΡΑΜΜΑ Α\nΣΤΑΘΕΡΕΣ\n  κ = 5\nΜΕΤΑΒΛΗΤΕΣ\n  ΑΚΕΡΑΙΕΣ: k\nΑΡΧΗ\n  ΓΙΑ κ";
    expect(type(constant, constant.length, " ", "glossa")).toBe(`${constant} `);
  });

  it("is not looked for inside a word with separate accent marks", () => {
    const word = "άθροισμα".normalize("NFD");
    const doc = `ΠΡΟΓΡΑΜΜΑ Α\nΜΕΤΑΒΛΗΤΕΣ\n  ΑΚΕΡΑΙΕΣ: α, ${word}\nΑΡΧΗ\n  ΓΙΑ α`;
    expect(type(doc, doc.length, " ", "glossa")).toContain(`ΑΚΕΡΑΙΕΣ: a, ${word}`);
  });
});
