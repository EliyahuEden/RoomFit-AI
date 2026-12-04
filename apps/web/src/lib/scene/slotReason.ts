/**
 * The short reason hung on a conflicted piece's tag, taken from the fit
 * engine's message: "Wardrobe needs 600 mm clear in front. Only 200 mm is
 * free (limited by a wall)." becomes "needs 600 mm, 200 mm free".
 */
export function slotReason(name: string, message: string, max = 34): string {
  const need = message.match(/needs (\d[\d\s]*mm)/)?.[1];
  const free = message.match(/Only (\d[\d\s]*mm) is free/)?.[1];
  if (need && free) return `needs ${need}, ${free} free`;
  let text = (message.split(/(?<=\.)\s/)[0] ?? message).replace(/\.$/, "").trim();
  if (text.startsWith(`${name} `)) text = text.slice(name.length + 1);
  if (!text) return "can't stand here";
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max / 2))}…`;
}

/**
 * The two lines on a conflicted piece's tag, in the plan and in 3D alike:
 * its name (with how many more problems it has) and the first reason.
 */
export function slotTagLines(name: string, messages: string[]): [string, string] | null {
  if (messages.length === 0) return null;
  return [
    messages.length > 1 ? `${name} (+${messages.length - 1} more)` : name,
    slotReason(name, messages[0]!),
  ];
}
