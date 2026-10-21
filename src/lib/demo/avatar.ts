// Initials avatar for demo personas and cabinets (no Clerk image to show).
// Pure: returns an SVG data URI usable as <Image src unoptimized>.

export function initialsAvatar(name: string, background = "#4A6AF6"): string {
  const initials =
    name
      .replace(/^Dr\.\s+/, "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">` +
    `<rect width="64" height="64" fill="${background}"/>` +
    `<text x="50%" y="50%" dy=".35em" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="26" fill="#fff">${initials}</text>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
