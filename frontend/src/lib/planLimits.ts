// The plans' numbers, server-safe (the landing page shows them); lib/plan.ts, the
// client side, re-exports them. They mirror backend/app/core/plans.py, which
// enforces them, so change both together.

/**
 * Whether the app offers Diamond. Off for now: nothing mentions it, except to students
 * who already have it (lib/plan.ts showsDiamond), who must still be able to cancel.
 * `true` brings it all back; also uncomment it in README.md and docs/user-guide.md
 * (its contents too).
 */
export const DIAMOND_OFFERED: boolean = false;

/** Diamond's monthly price; the landing page's English version adds its own «/ month». */
export const DIAMOND_AMOUNT = "$5";
export const DIAMOND_PRICE = `${DIAMOND_AMOUNT} / μήνα`;

export const FREE_LIMITS = {
  daily_tokens: 30_000,
  max_programs: 5,
  max_themes: 3,
} as const;

/** Diamond's limits (the server's defaults; its env can change them). */
export const DIAMOND_LIMITS = {
  daily_tokens: 100_000,
  max_programs: 50,
  max_themes: 20,
} as const;
