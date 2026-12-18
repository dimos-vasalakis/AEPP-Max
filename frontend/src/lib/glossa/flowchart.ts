/**
 * Διάγραμμα ροής: lays out a chart from /flowchart (backend glossa/flowchart.py) the
 * way the textbook draws one (Σχ. 2.1–2.6). Flow runs down the middle from Αρχή to
 * Τέλος:
 * - ΑΝ: ΝΑΙ goes right. With an ΑΛΛΙΩΣ, ΟΧΙ goes left, and both join under the diamond.
 * - ΑΛΛΙΩΣ_ΑΝ and ΕΠΙΛΕΞΕ are a row of diamonds: ΝΑΙ goes down, ΟΧΙ to the next one.
 * - ΟΣΟ (and ΓΙΑ): the diamond first. ΝΑΙ goes left into the body, which goes back up
 *   above the diamond; ΟΧΙ goes on down.
 * - ΜΕΧΡΙΣ_ΟΤΟΥ: the body first, then the diamond. ΟΧΙ goes back up, ΝΑΙ goes on down.
 *
 * Pure: it returns shapes, lines and labels in chart units. FlowchartPanel draws them.
 */
import type { FlowNode, FlowUnit } from "./types";

export const FONT_SIZE = 13;
/** Charts use a monospace font: every character is 0.6em wide. */
const CHAR = FONT_SIZE * 0.6;
export const LINE_HEIGHT = 17;
const PAD_X = 12;
const PAD_Y = 8;
/** The arrow between one shape and the next. */
const GAP = 22;
/** The parallelogram's slant. */
export const SLANT = 10;
/** Room between a branch and the line or diamond next to it. */
const ROOM = 18;
/** How far right of the line a «ΝΑΙ»/«ΟΧΙ» under a diamond reaches, with some room. */
const LABEL = 40;
/** Longest line of a shape, and of a diamond, before its text wraps. */
const BOX_CHARS = 34;
const DIAMOND_CHARS = 20;

export type ShapeKind = "terminal" | "process" | "io" | "call" | "decision";

export type Shape = {
  kind: ShapeKind;
  /** Center x, top y, width and height. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The text, one entry per drawn line. */
  text: string[];
  /** Source lines it stands for (none for Αρχή and Τέλος). */
  lines: number[];
};

export type Edge = { points: [number, number][]; arrow: boolean };

export type Label = { x: number; y: number; text: "ΝΑΙ" | "ΟΧΙ"; anchor: "start" | "end" };

export type Drawing = {
  shapes: Shape[];
  edges: Edge[];
  labels: Label[];
  /** Where lines join, drawn as a dot (above a loop's diamond or body). */
  dots: [number, number][];
  /** The chart's extent: x from `left` to `right`, y from 0 to `height`. */
  left: number;
  right: number;
  height: number;
};

/**
 * A laid-out block, around its own axis: it is entered at (0, 0) and left at (0, height).
 * `entry`: how far down its first shape starts (a chain's first diamond, when a later one is
 * taller), so the arrow into it reaches that shape.
 */
type Laid = {
  left: number;
  right: number;
  height: number;
  entry?: number;
  draw: (ox: number, oy: number, out: Drawing) => void;
};

const EMPTY: Laid = { left: 0, right: 0, height: 0, draw: () => {} };

/** A unit's whole chart: Αρχή, its blocks, Τέλος. */
export function layoutUnit(unit: FlowUnit): Drawing {
  const laid = sequence([terminal("Αρχή"), ...unit.body.map(block), terminal("Τέλος")]);
  const out: Drawing = {
    shapes: [],
    edges: [],
    labels: [],
    dots: [],
    left: laid.left,
    right: laid.right,
    height: laid.height,
  };
  laid.draw(0, 0, out);
  return out;
}

/** Wraps at spaces to lines of at most `max` characters (a longer word keeps its own line). */
export function wrap(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && line.length + 1 + word.length > max) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const width = (lines: string[]) => Math.max(...lines.map((l) => l.length)) * CHAR;

/** Where the arrow into a block placed at `top` ends. */
const into = (laid: Laid, top: number) => top + (laid.entry ?? 0);

function block(node: FlowNode): Laid {
  switch (node.kind) {
    case "process":
    case "io":
    case "call":
      return box(node.kind, node.text, node.lines);
    case "if":
      return node.otherwise === null ? ifThen(node) : ifElse(node);
    case "chain":
      return chain(node);
    case "while":
      return whileLoop(node);
    case "until":
      return untilLoop(node);
  }
}

function sequence(items: Laid[]): Laid {
  if (items.length === 0) return EMPTY;
  const height = items.reduce((sum, item) => sum + item.height, 0) + GAP * (items.length - 1);
  return {
    left: Math.min(...items.map((i) => i.left)),
    right: Math.max(...items.map((i) => i.right)),
    height,
    entry: items[0].entry,
    draw(ox, oy, out) {
      let y = oy;
      items.forEach((item, i) => {
        if (i > 0) {
          out.edges.push({
            points: [
              [ox, y],
              [ox, into(item, y + GAP)],
            ],
            arrow: true,
          });
          y += GAP;
        }
        item.draw(ox, y, out);
        y += item.height;
      });
    },
  };
}

function shapeLaid(shape: Omit<Shape, "x" | "y">): Laid {
  return {
    left: -shape.w / 2,
    right: shape.w / 2,
    height: shape.h,
    draw: (ox, oy, out) => out.shapes.push({ ...shape, x: ox, y: oy }),
  };
}

function terminal(text: string): Laid {
  return shapeLaid({ kind: "terminal", w: Math.max(80, text.length * CHAR + 40), h: 30, text: [text], lines: [] });
}

function box(kind: "process" | "io" | "call", text: string[], lines: number[]): Laid {
  // A wrapped line keeps the source line of the text it came from.
  const drawn: string[] = [];
  const at: number[] = [];
  text.forEach((t, i) => {
    for (const part of wrap(t, BOX_CHARS)) {
      drawn.push(part);
      at.push(lines[i]);
    }
  });
  const w = width(drawn) + 2 * PAD_X + (kind === "io" ? 2 * SLANT : 0);
  return shapeLaid({
    kind,
    w: Math.max(w, 60),
    h: drawn.length * LINE_HEIGHT + 2 * PAD_Y,
    text: drawn,
    lines: [...new Set(at)],
  });
}

type Diamond = { w: number; h: number; text: string[]; lines: number[] };

/**
 * A diamond big enough for its text: the smallest rhombus around a box of half-sizes
 * (p, q) has half-diagonals (2p, 2q), so it grows taller, not only wider, with more lines.
 */
function diamond(condition: string, line: number): Diamond {
  const text = wrap(condition, DIAMOND_CHARS);
  const p = width(text) / 2 + 6;
  const q = (text.length * LINE_HEIGHT) / 2 + 4;
  const h = Math.max(44, 4 * q);
  return { w: Math.max(4 * p, h * 1.3), h, text, lines: [line] };
}

function drawDiamond(d: Diamond, cx: number, top: number, out: Drawing) {
  out.shapes.push({ kind: "decision", x: cx, y: top, w: d.w, h: d.h, text: d.text, lines: d.lines });
}

/** How far a diamond reaches sideways at `below` under its side corners. */
function reach(d: Diamond, below: number): number {
  return (d.w / 2) * Math.max(0, 1 - below / (d.h / 2));
}

/** ΑΝ without ΑΛΛΙΩΣ (Σχ. 2.2): ΝΑΙ right into the block, ΟΧΙ straight down; they join below. */
function ifThen(node: FlowNode): Laid {
  const d = diamond(node.text[0], node.lines[0]);
  const yes = sequence(node.body.map(block));
  const corner = d.h / 2;
  const top = corner + GAP;
  // Clear of the diamond, and of the «ΟΧΙ» under it (LABEL wide).
  const x = Math.max(d.w / 2 + ROOM, reach(d, GAP) + ROOM - yes.left, LABEL - yes.left);
  const join = Math.max(d.h, top + yes.height) + GAP;
  return {
    left: -d.w / 2,
    right: x + Math.max(yes.right, 0),
    height: join,
    draw(ox, oy, out) {
      drawDiamond(d, ox, oy, out);
      const vy = oy + corner;
      out.labels.push({ x: ox + d.w / 2 + 4, y: vy - 5, text: "ΝΑΙ", anchor: "start" });
      out.labels.push({ x: ox + 5, y: oy + d.h + 13, text: "ΟΧΙ", anchor: "start" });
      out.edges.push({
        points: [
          [ox, oy + d.h],
          [ox, oy + join],
        ],
        arrow: false,
      });
      if (yes.height === 0) {
        out.edges.push({
          points: [
            [ox + d.w / 2, vy],
            [ox + x, vy],
            [ox + x, oy + join],
            [ox, oy + join],
          ],
          arrow: true,
        });
        return;
      }
      out.edges.push({
        points: [
          [ox + d.w / 2, vy],
          [ox + x, vy],
          [ox + x, into(yes, oy + top)],
        ],
        arrow: true,
      });
      yes.draw(ox + x, oy + top, out);
      out.edges.push({
        points: [
          [ox + x, oy + top + yes.height],
          [ox + x, oy + join],
          [ox, oy + join],
        ],
        arrow: true,
      });
    },
  };
}

/** ΑΝ … ΑΛΛΙΩΣ (Σχ. 2.3): ΟΧΙ left, ΝΑΙ right, joined by a line under both. */
function ifElse(node: FlowNode): Laid {
  const d = diamond(node.text[0], node.lines[0]);
  const yes = sequence(node.body.map(block));
  const no = sequence((node.otherwise ?? []).map(block));
  const corner = d.h / 2;
  const top = corner + GAP;
  const inner = reach(d, GAP) + ROOM;
  const rx = Math.max(d.w / 2 + ROOM, inner - yes.left);
  const lx = -Math.max(d.w / 2 + ROOM, inner + no.right);
  const join = Math.max(d.h, top + Math.max(yes.height, no.height)) + GAP;
  const side = (laid: Laid, x: number, ox: number, oy: number, out: Drawing) => {
    const vy = oy + corner;
    const from: [number, number] = [ox + (x < 0 ? -d.w / 2 : d.w / 2), vy];
    if (laid.height === 0) {
      out.edges.push({ points: [from, [ox + x, vy], [ox + x, oy + join]], arrow: false });
      return;
    }
    out.edges.push({ points: [from, [ox + x, vy], [ox + x, into(laid, oy + top)]], arrow: true });
    laid.draw(ox + x, oy + top, out);
    out.edges.push({
      points: [
        [ox + x, oy + top + laid.height],
        [ox + x, oy + join],
      ],
      arrow: false,
    });
  };
  return {
    left: lx + Math.min(no.left, 0),
    right: rx + Math.max(yes.right, 0),
    height: join,
    draw(ox, oy, out) {
      drawDiamond(d, ox, oy, out);
      const vy = oy + corner;
      out.labels.push({ x: ox + d.w / 2 + 4, y: vy - 5, text: "ΝΑΙ", anchor: "start" });
      out.labels.push({ x: ox - d.w / 2 - 4, y: vy - 5, text: "ΟΧΙ", anchor: "end" });
      side(yes, rx, ox, oy, out);
      side(no, lx, ox, oy, out);
      out.edges.push({
        points: [
          [ox + lx, oy + join],
          [ox + rx, oy + join],
        ],
        arrow: false,
      });
    },
  };
}

/** ΑΛΛΙΩΣ_ΑΝ and ΕΠΙΛΕΞΕ (Σχ. 2.4): diamonds in a row, ΟΧΙ on to the next, ΝΑΙ down. */
function chain(node: FlowNode): Laid {
  // Only ΠΕΡΙΠΤΩΣΗ ΑΛΛΙΩΣ: nothing to ask (the backend sends its block; a guard all the same).
  if (node.cases.length === 0) return sequence((node.otherwise ?? []).map(block));
  const diamonds = node.cases.map((c) => diamond(c.condition, c.line));
  const bodies = node.cases.map((c) => sequence(c.body.map(block)));
  const last = sequence((node.otherwise ?? []).map(block));
  const rowH = Math.max(...diamonds.map((d) => d.h));
  const cy = rowH / 2;
  const top = rowH + GAP;
  // Each column's axis: far enough right of the one before for both diamonds and blocks.
  const xs: number[] = [0];
  for (let i = 1; i < diamonds.length; i++) {
    const before = Math.max(diamonds[i - 1].w / 2, bodies[i - 1].right);
    xs.push(xs[i - 1] + before + 2 * ROOM + Math.max(diamonds[i].w / 2, -bodies[i].left));
  }
  const n = diamonds.length - 1;
  const lastX = xs[n] + Math.max(diamonds[n].w / 2, bodies[n].right) + 2 * ROOM + Math.max(0, -last.left);
  const join = top + Math.max(last.height, ...bodies.map((b) => b.height)) + GAP;
  return {
    left: Math.min(-diamonds[0].w / 2, bodies[0].left),
    right: lastX + Math.max(last.right, 0),
    height: join,
    // The row is centered on its tallest diamond; the arrow in reaches the first one.
    entry: cy - diamonds[0].h / 2,
    draw(ox, oy, out) {
      diamonds.forEach((d, i) => {
        const x = ox + xs[i];
        drawDiamond(d, x, oy + cy - d.h / 2, out);
        const right = x + d.w / 2;
        const next = i < n ? ox + xs[i + 1] - diamonds[i + 1].w / 2 : ox + lastX;
        out.labels.push({ x: right + 4, y: oy + cy - 5, text: "ΟΧΙ", anchor: "start" });
        out.labels.push({ x: x + 5, y: oy + cy + d.h / 2 + 13, text: "ΝΑΙ", anchor: "start" });
        if (i < n)
          out.edges.push({
            points: [
              [right, oy + cy],
              [next, oy + cy],
            ],
            arrow: true,
          });
        else if (last.height > 0)
          out.edges.push({
            points: [
              [right, oy + cy],
              [next, oy + cy],
              [next, into(last, oy + top)],
            ],
            arrow: true,
          });
        else
          out.edges.push({
            points: [
              [right, oy + cy],
              [next, oy + cy],
              [next, oy + join],
            ],
            arrow: false,
          });
        const body = bodies[i];
        const bottom = oy + cy + d.h / 2;
        if (body.height === 0) {
          out.edges.push({
            points: [
              [x, bottom],
              [x, oy + join],
            ],
            arrow: false,
          });
          return;
        }
        out.edges.push({
          points: [
            [x, bottom],
            [x, into(body, oy + top)],
          ],
          arrow: true,
        });
        body.draw(x, oy + top, out);
        out.edges.push({
          points: [
            [x, oy + top + body.height],
            [x, oy + join],
          ],
          arrow: false,
        });
      });
      if (last.height > 0) {
        last.draw(ox + lastX, oy + top, out);
        out.edges.push({
          points: [
            [ox + lastX, oy + top + last.height],
            [ox + lastX, oy + join],
          ],
          arrow: false,
        });
      }
      out.edges.push({
        points: [
          [ox, oy + join],
          [ox + lastX, oy + join],
        ],
        arrow: false,
      });
    },
  };
}

/** Where a loop's back line joins the flow: its top, above its diamond or body. */
const ENTRY = 0;

/** ΟΣΟ and ΓΙΑ (Σχ. 2.6): ΝΑΙ left into the body, which loops back above the diamond. */
function whileLoop(node: FlowNode): Laid {
  const d = diamond(node.text[0], node.lines[0]);
  const body = sequence(node.body.map(block));
  const dTop = ENTRY + GAP;
  const corner = dTop + d.h / 2;
  const top = corner + GAP;
  const bx = -Math.max(d.w / 2 + ROOM, reach(d, GAP) + ROOM + body.right);
  const back = top + body.height + GAP * 0.75;
  const lane = bx + Math.min(body.left, 0) - ROOM;
  const height = Math.max(dTop + d.h + GAP, back + GAP * 0.75);
  return {
    left: lane,
    right: d.w / 2,
    height,
    draw(ox, oy, out) {
      out.edges.push({
        points: [
          [ox, oy],
          [ox, oy + dTop],
        ],
        arrow: true,
      });
      out.dots.push([ox, oy + ENTRY]);
      drawDiamond(d, ox, oy + dTop, out);
      out.labels.push({ x: ox - d.w / 2 - 4, y: oy + corner - 5, text: "ΝΑΙ", anchor: "end" });
      out.labels.push({ x: ox + 5, y: oy + dTop + d.h + 13, text: "ΟΧΙ", anchor: "start" });
      out.edges.push({
        points: [
          [ox, oy + dTop + d.h],
          [ox, oy + height],
        ],
        arrow: false,
      });
      if (body.height > 0) {
        out.edges.push({
          points: [
            [ox - d.w / 2, oy + corner],
            [ox + bx, oy + corner],
            [ox + bx, into(body, oy + top)],
          ],
          arrow: true,
        });
        body.draw(ox + bx, oy + top, out);
      } else {
        out.edges.push({
          points: [
            [ox - d.w / 2, oy + corner],
            [ox + bx, oy + corner],
          ],
          arrow: false,
        });
      }
      const from = body.height > 0 ? oy + top + body.height : oy + corner;
      out.edges.push({
        points: [
          [ox + bx, from],
          [ox + bx, oy + back],
          [ox + lane, oy + back],
          [ox + lane, oy + ENTRY],
          [ox, oy + ENTRY],
        ],
        arrow: true,
      });
    },
  };
}

/** ΜΕΧΡΙΣ_ΟΤΟΥ (the 2022 answer): the body, then the diamond; ΟΧΙ back up, ΝΑΙ on. */
function untilLoop(node: FlowNode): Laid {
  const d = diamond(node.text[0], node.lines[0]);
  const body = sequence(node.body.map(block));
  const bodyTop = ENTRY + GAP;
  const dTop = body.height > 0 ? bodyTop + body.height + GAP : bodyTop;
  const corner = dTop + d.h / 2;
  const lane = Math.max(d.w / 2, body.right) + ROOM;
  const height = dTop + d.h + GAP * 0.75;
  return {
    left: Math.min(-d.w / 2, body.left),
    right: lane,
    height,
    draw(ox, oy, out) {
      out.edges.push({
        points: [
          [ox, oy],
          [ox, into(body, oy + bodyTop)],
        ],
        arrow: true,
      });
      out.dots.push([ox, oy + ENTRY]);
      if (body.height > 0) {
        body.draw(ox, oy + bodyTop, out);
        out.edges.push({
          points: [
            [ox, oy + bodyTop + body.height],
            [ox, oy + dTop],
          ],
          arrow: true,
        });
      }
      drawDiamond(d, ox, oy + dTop, out);
      out.labels.push({ x: ox + d.w / 2 + 4, y: oy + corner - 5, text: "ΟΧΙ", anchor: "start" });
      out.labels.push({ x: ox + 5, y: oy + dTop + d.h + 13, text: "ΝΑΙ", anchor: "start" });
      out.edges.push({
        points: [
          [ox + d.w / 2, oy + corner],
          [ox + lane, oy + corner],
          [ox + lane, oy + ENTRY],
          [ox, oy + ENTRY],
        ],
        arrow: true,
      });
      out.edges.push({
        points: [
          [ox, oy + dTop + d.h],
          [ox, oy + height],
        ],
        arrow: false,
      });
    },
  };
}
