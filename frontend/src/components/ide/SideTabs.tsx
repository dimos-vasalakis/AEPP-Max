"use client";

/** What the column beside the editor shows: the agent, or a run's variables. */
export type SideTab = "agent" | "variables";

const LABELS: Record<SideTab, string> = { agent: "Agent", variables: "Μεταβλητές" };

/** The column's tabs, in the header of whichever panel shows. */
export function SideTabs({ tab, onTab }: { tab: SideTab; onTab: (tab: SideTab) => void }) {
  return (
    <div role="tablist" aria-label="Πλαϊνή στήλη" className="flex h-full items-stretch gap-3">
      {(Object.keys(LABELS) as SideTab[]).map((t) => (
        <button
          key={t}
          type="button"
          role="tab"
          aria-selected={t === tab}
          onClick={() => onTab(t)}
          className={`side-tab -mb-px border-b-2 px-0.5 text-sm font-semibold ${
            t === tab ? "border-accent text-text" : "border-transparent text-muted hover:text-text"
          }`}
        >
          {LABELS[t]}
        </button>
      ))}
    </div>
  );
}

/**
 * Opens or closes the column (Agent and Μεταβλητές together): in the column's header
 * to close it, in the navbar, left of the account, to open it again. Per visit; a run
 * opens it on Μεταβλητές. `data-side-toggle` lets Ide move focus to the other one.
 */
export function SideToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const label = open ? "Κλείσιμο πλαϊνής στήλης" : "Άνοιγμα πλαϊνής στήλης";
  return (
    <button
      type="button"
      onClick={onToggle}
      data-side-toggle
      aria-label={label}
      data-tip={label}
      data-tip-align="right"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-panel-2 hover:text-text"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
        <rect x="3" y="5" width="18" height="14" rx="2.5" stroke="currentColor" strokeWidth="2" />
        <rect x="14" y="7" width="5" height="10" rx="1" fill="currentColor" />
      </svg>
    </button>
  );
}
