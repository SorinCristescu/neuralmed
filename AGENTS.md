<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Tenant-scoped client state

Everything under `src/app/(practice)/` renders inside a page column keyed on
`ctx.practiceId` (see `(practice)/layout.tsx`). Client components may seed
state from server props (`useState(initialX)`) or fetch once on mount because
switching the cabinet remounts that column. Anything rendered by the layout
OUTSIDE `{children}` (shell islands such as `AssistantLauncher`) must carry
`key={ctx.practiceId}` itself. Background: docs/audit-org-switch-staleness.md.
