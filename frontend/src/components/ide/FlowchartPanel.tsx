"use client";

import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api/client";
import { type Drawing, FONT_SIZE, LINE_HEIGHT, layoutUnit, type Shape, SLANT } from "@/lib/glossa/flowchart";
import type { ErrorInfo, Flowchart, Language } from "@/lib/glossa/types";

type Props = {
  /** The code that ran, and its language: the chart is of that, not of later edits. */
  code: string;
  language: Language;
  /** The code changed since this run. */
  stale: boolean;
  /** The column's tabs, for the header. */
  tabs: ReactNode;
  /** The button that closes the column, at the header's right end. */
  close?: ReactNode;
};

type Loaded = { state: "loading" } | { state: "done"; chart: Flowchart } | { state: "failed"; message: string };

// The last chart fetched, so switching tabs back and forth doesn't ask again.
let cached: { key: string; chart: Flowchart } | null = null;

const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2];
const PAD = 16;

/**
 * Διάγραμμα ροής: the chart of the program that just finished, drawn as the textbook
 * draws one (lib/glossa/flowchart.ts), the program first, then each subprogram.
 * Offered only once a run has ended normally; it goes away with Μεταβλητές.
 */
export function FlowchartPanel({ code, language, stale, tabs, close }: Props) {
  const key = `${language}\n${code}`;
  // What /flowchart answered, for which code; the last chart is kept (`cached`) for coming back.
  const [fetched, setFetched] = useState<{ key: string; loaded: Loaded } | null>(null);
  const loaded: Loaded =
    cached?.key === key
      ? { state: "done", chart: cached.chart }
      : fetched?.key === key
        ? fetched.loaded
        : { state: "loading" };
  const [zoom, setZoom] = useState(3);

  useEffect(() => {
    if (cached?.key === key) return;
    const controller = new AbortController();
    apiFetch<{ flowchart: Flowchart | null; error: ErrorInfo | null }>("/flowchart", {
      method: "POST",
      body: JSON.stringify({ code, language }),
      signal: controller.signal,
    })
      .then(({ flowchart, error }) => {
        if (flowchart) cached = { key, chart: flowchart };
        setFetched({
          key,
          loaded: flowchart
            ? { state: "done", chart: flowchart }
            : { state: "failed", message: error?.message ?? "Δεν φτιάχτηκε το διάγραμμα." },
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setFetched({
          key,
          loaded: { state: "failed", message: "Δεν ήταν δυνατή η σύνδεση με τον διερμηνευτή. Δοκίμασε ξανά." },
        });
      });
    return () => controller.abort();
  }, [key, code, language]);

  const chart = loaded.state === "done" ? loaded.chart : null;
  const drawings = useMemo(
    () => (chart ? chart.units.map((u) => ({ title: u.title, drawing: layoutUnit(u) })) : []),
    [chart],
  );
  const scale = ZOOMS[zoom];

  return (
    <section className="ide-pane flex h-[80dvh] min-h-0 flex-col border-t border-border bg-output lg:h-auto lg:border-t-0 lg:border-l">
      <div className="side-header flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 font-sans">
        {tabs}
        <div className="ml-auto">{close}</div>
      </div>
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2 text-xs">
        <p className="min-w-0 flex-1 text-muted">
          {stale ? (
            <span className="text-warn">Ο κώδικας άλλαξε μετά την εκτέλεση.</span>
          ) : (
            "Το πρόγραμμα που εκτελέστηκε."
          )}
        </p>
        <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Μέγεθος διαγράμματος">
          <ZoomButton label="Σμίκρυνση" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>
            −
          </ZoomButton>
          <button
            type="button"
            onClick={() => setZoom(3)}
            className="w-11 rounded-md py-0.5 text-center tabular-nums text-muted hover:bg-panel-2 hover:text-text"
            aria-label="Αρχικό μέγεθος"
          >
            {Math.round(scale * 100)}%
          </button>
          <ZoomButton label="Μεγέθυνση" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}>
            +
          </ZoomButton>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {loaded.state === "loading" && <p className="p-4 text-sm text-muted">Σχεδιάζεται το διάγραμμα…</p>}
        {loaded.state === "failed" && <p className="p-4 text-sm text-muted">{loaded.message}</p>}
        {drawings.map(({ title, drawing }, i) => (
          <figure key={i} className="flowchart px-3 py-3">
            {drawings.length > 1 && (
              <figcaption className="mb-2 font-[family-name:var(--editor-font)] text-xs font-semibold text-text">
                {title}
              </figcaption>
            )}
            <Chart drawing={drawing} scale={scale} />
          </figure>
        ))}
      </div>
    </section>
  );
}

function ZoomButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-6 w-6 items-center justify-center rounded-md text-base text-muted hover:bg-panel-2 hover:text-text disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

function Chart({ drawing, scale }: { drawing: Drawing; scale: number }) {
  // Each chart's own marker id: a program with subprograms draws several.
  const arrow = `flow-arrow-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const { left, right, height } = drawing;
  const w = right - left + 2 * PAD;
  const h = height + 2 * PAD;
  return (
    <svg
      role="img"
      // Not the title: it holds the program's name, and click breadcrumbs quote aria-labels.
      aria-label="Διάγραμμα ροής"
      width={w * scale}
      height={h * scale}
      viewBox={`${left - PAD} ${-PAD} ${w} ${h}`}
      className="mx-auto block"
      style={{ fontFamily: "var(--editor-font)" }}
    >
      <defs>
        <marker
          id={arrow}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0,0 L10,5 L0,10 z" className="flow-arrowhead" />
        </marker>
      </defs>
      {drawing.edges.map((edge, i) => (
        <polyline
          key={`e${i}`}
          points={edge.points.map(([x, y]) => `${x},${y}`).join(" ")}
          className="flow-edge"
          markerEnd={edge.arrow ? `url(#${arrow})` : undefined}
        />
      ))}
      {drawing.dots.map(([x, y], i) => (
        <circle key={`d${i}`} cx={x} cy={y} r={3} className="flow-dot" />
      ))}
      {drawing.shapes.map((shape, i) => (
        <ShapeView key={`s${i}`} shape={shape} />
      ))}
      {drawing.labels.map((label, i) => (
        <text key={`l${i}`} x={label.x} y={label.y} textAnchor={label.anchor} className="flow-label">
          {label.text}
        </text>
      ))}
    </svg>
  );
}

function ShapeView({ shape }: { shape: Shape }) {
  const { x, y, w, h } = shape;
  const l = x - w / 2;
  const r = x + w / 2;
  let outline: ReactNode;
  switch (shape.kind) {
    case "terminal":
      outline = <rect x={l} y={y} width={w} height={h} rx={h / 2} className="flow-shape" />;
      break;
    case "process":
    case "call":
      outline = <rect x={l} y={y} width={w} height={h} className="flow-shape" />;
      break;
    case "io":
      outline = (
        <polygon points={`${l + SLANT},${y} ${r},${y} ${r - SLANT},${y + h} ${l},${y + h}`} className="flow-shape" />
      );
      break;
    case "decision":
      outline = (
        <polygon
          points={`${x},${y} ${r},${y + h / 2} ${x},${y + h} ${l},${y + h / 2}`}
          className="flow-shape flow-decision"
        />
      );
      break;
  }
  // The text's lines centered in the shape; the baseline sits a little under each line's middle.
  const first = y + h / 2 - ((shape.text.length - 1) * LINE_HEIGHT) / 2 + FONT_SIZE * 0.35;
  return (
    <g>
      {shape.lines.length > 0 && (
        <title>{shape.lines.length === 1 ? `Γραμμή ${shape.lines[0]}` : `Γραμμές ${shape.lines.join(", ")}`}</title>
      )}
      {outline}
      <text textAnchor="middle" className="flow-text" fontSize={FONT_SIZE}>
        {shape.text.map((line, i) => (
          <tspan key={i} x={x} y={first + i * LINE_HEIGHT} xmlSpace="preserve">
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
}
