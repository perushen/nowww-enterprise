/**
 * Tidying a South African number, without deciding whether it is one.
 *
 * The distinction is the whole point. The web flows deliberately carry no
 * `+27` regex of their own -- there is a test asserting it -- because a client
 * rule that disagrees with the server is worse than no rule: it either blocks
 * a number the server would take, or promises one it will refuse.
 *
 * So this converts the ways people actually type a number into the one shape
 * the server reads, and says nothing about whether the result is acceptable.
 * The server decides that, and its answer is what gets shown.
 */
export function tidySouthAfricanPhone(input: string): string {
  const trimmed = input.trim();
  const digits = trimmed.replace(/[^\d]/g, "");
  if (!digits) return trimmed;

  // 0821234567 -> +27821234567
  if (/^0\d{9}$/.test(digits)) return `+27${digits.slice(1)}`;
  // 27821234567 or +27821234567
  if (/^27\d{9}$/.test(digits)) return `+${digits}`;
  // 0027821234567, as dialled from abroad
  if (/^0027\d{9}$/.test(digits)) return `+${digits.slice(2)}`;
  // Anything else is handed over as typed, for the server to judge.
  return trimmed.startsWith("+") ? `+${digits}` : trimmed;
}
