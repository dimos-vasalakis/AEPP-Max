import { describe, expect, it } from "vitest";
import { type Drawing, layoutUnit, type Shape, wrap } from "./flowchart";
import type { FlowCase, FlowNode } from "./types";

const node = (kind: FlowNode["kind"], text: string[], more: Partial<FlowNode> = {}): FlowNode => ({
  kind,
  text,
  lines: text.map((_, i) => i + 1),
  body: [],
  otherwise: null,
  cases: [],
  ...more,
});
const assign = (...text: string[]) => node("process", text);
const write = (text: string) => node("io", [text]);
const kase = (condition: string, body: FlowNode[]): FlowCase => ({ condition, line: 1, body });

/** The shape's outline: a diamond is a diamond, the rest their box. */
function outline(s: Shape): [number, number][] {
  const l = s.x - s.w / 2;
  const r = s.x + s.w / 2;
  if (s.kind === "decision") {
    return [
      [s.x, s.y],
      [r, s.y + s.h / 2],
      [s.x, s.y + s.h],
      [l, s.y + s.h / 2],
    ];
  }
  return [
    [l, s.y],
    [r, s.y],
    [r, s.y + s.h],
    [l, s.y + s.h],
  ];
}

/** Strictly inside the outline, by more than a pixel. */
function inside(s: Shape, [x, y]: [number, number]): boolean {
  const dx = Math.abs(x - s.x);
  const dy = Math.abs(y - (s.y + s.h / 2));
  if (s.kind === "decision") return dx / (s.w / 2 - 1) + dy / (s.h / 2 - 1) < 1;
  return dx < s.w / 2 - 1 && dy < s.h / 2 - 1;
}

/** On the outline, give or take half a pixel. */
function onOutline(s: Shape, [x, y]: [number, number]): boolean {
  const dx = Math.abs(x - s.x);
  const dy = Math.abs(y - (s.y + s.h / 2));
  if (s.kind === "decision") return Math.abs(dx / (s.w / 2) + dy / (s.h / 2) - 1) < 0.02;
  const inX = dx <= s.w / 2 + 0.5;
  const inY = dy <= s.h / 2 + 0.5;
  return (inX && Math.abs(dy - s.h / 2) < 0.5) || (inY && Math.abs(dx - s.w / 2) < 0.5);
}

/** Convex outlines overlap unless some edge's normal separates them (separating axis theorem). */
function overlap(a: Shape, b: Shape): boolean {
  const pa = outline(a);
  const pb = outline(b);
  for (const poly of [pa, pb]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      const [nx, ny] = [y2 - y1, x1 - x2];
      const project = (p: [number, number][]) => p.map(([x, y]) => x * nx + y * ny);
      const ra = project(pa);
      const rb = project(pb);
      if (Math.max(...ra) <= Math.min(...rb) || Math.max(...rb) <= Math.min(...ra)) return false;
    }
  }
  return true;
}

/** Shapes never overlap, and the extent holds every shape and line. */
function expectTidy(d: Drawing) {
  for (let i = 0; i < d.shapes.length; i++) {
    for (let j = i + 1; j < d.shapes.length; j++) {
      expect(overlap(d.shapes[i], d.shapes[j]), `${d.shapes[i].text} / ${d.shapes[j].text}`).toBe(false);
    }
  }
  const eps = 0.001;
  for (const s of d.shapes) {
    expect(s.x - s.w / 2).toBeGreaterThanOrEqual(d.left - eps);
    expect(s.x + s.w / 2).toBeLessThanOrEqual(d.right + eps);
    expect(s.y).toBeGreaterThanOrEqual(-eps);
    expect(s.y + s.h).toBeLessThanOrEqual(d.height + eps);
  }
  // Every shape but Αρχή has an arrow that ends on it.
  for (const shape of d.shapes.slice(1)) {
    const reached = d.edges.some((e) => e.arrow && onOutline(shape, e.points.at(-1)!));
    expect(reached, `no arrow reaches ${shape.text}`).toBe(true);
  }
  // No line runs through a shape: points along every segment stay out of each outline,
  // shrunk by a pixel so a line that ends on its edge is fine.
  for (const e of d.edges) {
    for (let i = 1; i < e.points.length; i++) {
      const [x1, y1] = e.points[i - 1];
      const [x2, y2] = e.points[i];
      const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1));
      for (let k = 0; k <= steps; k++) {
        const t = steps === 0 ? 0 : k / steps;
        const p: [number, number] = [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
        const hit = d.shapes.find((sh) => inside(sh, p));
        expect(hit, `line ${JSON.stringify(e.points)} crosses ${hit?.text}`).toBeUndefined();
      }
    }
  }
  for (const e of d.edges) {
    for (const [x, y] of e.points) {
      expect(x).toBeGreaterThanOrEqual(d.left - eps);
      expect(x).toBeLessThanOrEqual(d.right + eps);
      expect(y).toBeGreaterThanOrEqual(-eps);
      expect(y).toBeLessThanOrEqual(d.height + eps);
    }
  }
}

const chart = (body: FlowNode[]) => layoutUnit({ title: "ΠΡΟΓΡΑΜΜΑ Τ", body });

describe("layoutUnit", () => {
  it("runs from Αρχή to Τέλος down the middle (Σχ. 2.1)", () => {
    const d = chart([node("io", ["ΔΙΑΒΑΣΕ a, b"]), assign("c ← a + b"), write("ΓΡΑΨΕ c")]);
    expect(d.shapes.map((s) => [s.kind, s.text[0]])).toEqual([
      ["terminal", "Αρχή"],
      ["io", "ΔΙΑΒΑΣΕ a, b"],
      ["process", "c ← a + b"],
      ["io", "ΓΡΑΨΕ c"],
      ["terminal", "Τέλος"],
    ]);
    expect(new Set(d.shapes.map((s) => s.x))).toEqual(new Set([0]));
    expectTidy(d);
  });

  it("puts ΝΑΙ right and ΟΧΙ left of an ΑΝ … ΑΛΛΙΩΣ (Σχ. 2.3)", () => {
    const d = chart([node("if", ["a < b"], { body: [assign("c ← a + b")], otherwise: [assign("c ← a * b")] })]);
    const yes = d.shapes.find((s) => s.text[0] === "c ← a + b")!;
    const no = d.shapes.find((s) => s.text[0] === "c ← a * b")!;
    expect(yes.x).toBeGreaterThan(0);
    expect(no.x).toBeLessThan(0);
    const labels = Object.fromEntries(d.labels.map((l) => [l.text, l.x]));
    expect(labels["ΝΑΙ"]).toBeGreaterThan(0);
    expect(labels["ΟΧΙ"]).toBeLessThan(0);
    expectTidy(d);
  });

  it("lays ΑΛΛΙΩΣ_ΑΝ out as a row of diamonds (Σχ. 2.4)", () => {
    const d = chart([
      node("chain", [], {
        cases: [kase("a = 1", [write("ΓΡΑΨΕ 'Α'")]), kase("a = 2", [write("ΓΡΑΨΕ 'Β'")]), kase("a = 3", [])],
        otherwise: [write("ΓΡΑΨΕ 'Άγνωστος'")],
      }),
    ]);
    const diamonds = d.shapes.filter((s) => s.kind === "decision");
    expect(diamonds).toHaveLength(3);
    expect(new Set(diamonds.map((s) => s.y + s.h / 2)).size).toBe(1);
    expect(diamonds.map((s) => s.x)).toEqual([...diamonds.map((s) => s.x)].sort((a, b) => a - b));
    const otherwise = d.shapes.find((s) => s.text[0] === "ΓΡΑΨΕ 'Άγνωστος'")!;
    expect(otherwise.x).toBeGreaterThan(diamonds[2].x);
    expectTidy(d);
  });

  it("sends a while loop's ΝΑΙ left and back above the diamond (Σχ. 2.6)", () => {
    const d = chart([
      assign("i ← 1", "sum ← 0"),
      node("while", ["i ≤ 100"], { body: [assign("sum ← sum + i", "i ← i + 1")] }),
      write("ΓΡΑΨΕ sum"),
    ]);
    const diamond = d.shapes.find((s) => s.kind === "decision")!;
    const body = d.shapes.find((s) => s.text[0] === "sum ← sum + i")!;
    expect(body.x).toBeLessThan(0);
    expect(d.labels.find((l) => l.text === "ΝΑΙ")!.x).toBeLessThan(0);
    // The back line ends where the loop starts, above the diamond, with an arrow.
    const back = d.edges.find((e) => e.points.length === 5)!;
    expect(back.arrow).toBe(true);
    expect(back.points.at(-1)).toEqual([0, d.dots[0][1]]);
    expect(d.dots[0][1]).toBeLessThan(diamond.y);
    expectTidy(d);
  });

  it("puts a ΜΕΧΡΙΣ_ΟΤΟΥ diamond after its body, ΟΧΙ going back (2022 Β2)", () => {
    const d = chart([node("until", ["x ≤ 0"], { body: [assign("s ← s + x"), node("io", ["ΔΙΑΒΑΣΕ x"])] })]);
    const diamond = d.shapes.find((s) => s.kind === "decision")!;
    const first = d.shapes.find((s) => s.text[0] === "s ← s + x")!;
    expect(diamond.y).toBeGreaterThan(first.y);
    expect(d.labels.find((l) => l.text === "ΟΧΙ")!.x).toBeGreaterThan(0);
    expectTidy(d);
  });

  it("brings the arrow down to a chain's first diamond when a later one is taller", () => {
    const d = chart([
      node("chain", [], {
        cases: [kase("x = 1", [write("ΓΡΑΨΕ 1")]), kase("x ≥ 10 ΚΑΙ x ≤ 15 Ή x = 1000", [])],
        otherwise: null,
      }),
    ]);
    const [first, second] = d.shapes.filter((s) => s.kind === "decision");
    expect(second.h).toBeGreaterThan(first.h);
    expectTidy(d);
  });

  it("draws an ΕΠΙΛΕΞΕ with only ΑΛΛΙΩΣ as its block", () => {
    const d = chart([node("chain", [], { cases: [], otherwise: [write("ΓΡΑΨΕ x")] })]);
    expect(d.shapes.map((s) => s.text[0])).toEqual(["Αρχή", "ΓΡΑΨΕ x", "Τέλος"]);
    expectTidy(d);
  });

  it("keeps a long condition's diamond narrow enough for the column", () => {
    const d = chart([node("while", ["(a > 0 ΚΑΙ i ≤ 9) Ή (a < 0 ΚΑΙ i ≥ 9)"], { body: [assign("i ← i + a")] })]);
    const diamond = d.shapes.find((s) => s.kind === "decision")!;
    expect(diamond.w).toBeLessThan(380);
    expectTidy(d);
  });

  it("keeps deep nesting tidy", () => {
    const inner = node("if", ["x MOD 2 = 0"], {
      body: [node("until", ["y > 10"], { body: [assign("y ← y + 1")] })],
      otherwise: [
        node("chain", [], {
          cases: [kase("x = 1", [assign("a ← 1")]), kase("x = 2", [])],
          otherwise: null,
        }),
      ],
    });
    const d = chart([
      node("while", ["i ≤ 10"], { body: [inner, node("while", ["j > 0"], { body: [] }), assign("i ← i + 1")] }),
      node("if", ["ΟΧΙ (a > 0 Ή b > 0) ΚΑΙ c ≠ 3 ΚΑΙ ένα πολύ μεγάλο όνομα μεταβλητής > 0"], { body: [] }),
      node("call", ["ΚΑΛΕΣΕ Δ(a)"]),
    ]);
    expectTidy(d);
  });
});

describe("wrap", () => {
  it("breaks long text at spaces", () => {
    expect(wrap("a b c", 10)).toEqual(["a b c"]);
    expect(wrap("ΓΡΑΨΕ 'Δώσε τον αριθμό', x", 12)).toEqual(["ΓΡΑΨΕ 'Δώσε", "τον αριθμό',", "x"]);
    expect(wrap("πολύμεγάληλέξη x", 5)).toEqual(["πολύμεγάληλέξη", "x"]);
  });
});
