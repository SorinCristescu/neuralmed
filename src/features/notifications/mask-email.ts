/**
 * An address as the jurnalul emailurilor shows it: enough to recognise a
 * mistyped one ("io***@g***.com"), never enough to read it back.
 */
export function maskEmail(address: string): string {
  const email = address.trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at <= 0) return "***";
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const maskedLocal = `${local.slice(0, local.length > 3 ? 2 : 1)}***`;
  if (dot <= 0) return `${maskedLocal}@***`;
  return `${maskedLocal}@${domain[0]}***${domain.slice(dot)}`;
}
