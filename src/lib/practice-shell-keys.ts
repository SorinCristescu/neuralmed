// React keys for the (practice) shell islands that must restart when the
// cabinet or the member changes (AGENTS.md, docs/audit-org-switch-staleness.md).
// The page column and the assistant launcher are SIBLINGS, so their keys must
// differ: with equal keys, a demo persona switch left the old page column
// mounted next to the new one.
export function practiceShellKeys(ctx: { practiceId: string; memberId: string }) {
  const scope = `${ctx.practiceId}:${ctx.memberId}`;
  return { column: `column:${scope}`, assistant: `assistant:${scope}` };
}
