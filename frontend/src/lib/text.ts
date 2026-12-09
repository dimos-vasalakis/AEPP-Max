// Server-safe text helpers.

/**
 * At most `max` characters, counted as code points, the way the backend (Python
 * `len`, Postgres `char_length`) counts them. `slice` counts UTF-16 units, so it
 * can cut an emoji in half: a stray "�" on screen, and text the API refuses (422).
 */
export function cutToChars(text: string, max: number): string {
  return Array.from(text).slice(0, max).join("");
}
