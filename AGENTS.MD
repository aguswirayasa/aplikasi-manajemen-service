# Project instructions

## Stack

- Next.js 16
- TypeScript
- Prisma
- Sqlite
- Tailwind
- shadcn/ui
- nextauth

## Architecture

- Keep business logic out of React components.
- Prefer server-side data access.
- Reuse existing abstractions before creating new ones.

## Coding rules

- Do not introduce dependencies unless necessary.
- Do not silently change public APIs.
- Preserve existing behavior unless requested otherwise.
- Avoid speculative abstractions.
- Prefer small, reviewable changes.

## Validation

Before completing a task:

- run typecheck
- run tests relevant to modified code
- run lint
- inspect git diff
- report anything not verified

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
