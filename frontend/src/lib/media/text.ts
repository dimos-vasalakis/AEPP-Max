/** Puts transcribed words into the message box in place of the selection, a space
 *  between them and any word they'd touch; returns the new text and the cursor after them. */
export function insertSpoken(text: string, start: number, end: number, spoken: string) {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = before && !/\s$/.test(before) ? " " : "";
  const trail = after && !/^\s/.test(after) ? " " : "";
  const inserted = lead + spoken + trail;
  return { text: before + inserted + after, cursor: before.length + lead.length + spoken.length };
}
