# J-Sparepart Next.js Migration Implementation Plan

> **For agentic workers:** Use the available `subagent-driven-development` or `executing-plans` skill when implementation is requested. Steps use checkboxes. This document authorizes no implementation or production cutover by itself.

**Goal:** Replace the current application with Next.js, NextAuth, Prisma, SQLite, shadcn/ui and Tailwind while preserving verified workflows and data and correcting the enumerated integrity/access defects.

**Architecture:** One Node application and one local persistent SQLite database. Build at the current scaffold root, rehearse on copies, then switch once all parity and recovery gates pass.

**Tech Stack:** TypeScript, Next.js App Router, NextAuth Credentials/JWT, Prisma with a local SQLite adapter, shadcn/ui and compiled Tailwind CSS.

**Spec:** [prd.md](prd.md), [architecture.md](architecture.md). Delivery order: [roadmap.md](roadmap.md).

## Global constraints

- This planning task creates only these four documents. All application paths and commands below are future implementation work.
- Preserve the current working tree, including uncommitted template/static edits. Use [DESIGN.md](../DESIGN.md) and the read-only [legacy backend](../../app_fastapi/) as sources; existing root planning artifacts remain untouched.
- The target scaffold root has no Git metadata. Legacy commit `2e28f7a` belongs only to nested `app_fastapi/.git`; do not attribute it to the target scaffold.
- Use the verified installed contract: Next.js 16.3.4, React 19.2.8, Prisma 7.10.0 with `prisma7.config.ts`, and next-auth 4.24.15 using v4 APIs. Do not mix Auth.js v5 examples.
- Do not run schema reset, automatic destructive sync, or application startup against the operational legacy database during development. `main.py` creates tables on import; use isolated fixture configuration for legacy comparisons.
- Preserve all 16 legacy tables, IDs and transaction price/customer snapshots. Money conversion, timestamp interpretation and cash-link reconciliation are explicit, verified steps.
- Every role/branch/money/stock boundary is validated on the server. One business operation equals one transaction. Use real temporary on-disk SQLite for integrity tests.
- UI copy stays Indonesian, primary `#087C8C`, brand dark `#153B50`, background `#F4F8F8`; all interactions and print routes are part of acceptance.
- Do not create OAuth, a general ledger framework, Redis, a shared live dual-writer migration, generic repositories or a new design system.

## Task dependencies and evidence

`T01 -> T02 -> T03 -> T04 -> T05 -> T06 -> T07 -> T08 -> T09` is the safe single-engineer order. Some UI work can overlap once access/data contracts stabilize, but do not split ownership of the shared schema or transaction modules across simultaneous changes.

Implementation creates these package scripts; they do not exist yet:

| Command, from the current scaffold root | Contract |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint CLI using the selected Next.js release's supported config |
| `npm test -- tests/sales.test.ts` | Vitest run for named file; integration tests use an isolated file database and Prisma adapter, no database mocks |
| `npm run test:e2e` | Playwright against a separately seeded local application |
| `npm run build` | Next.js production build |
| `npm run db:inspect -- --source <absolute-copy-path>` | `tsx scripts/inspect-legacy.ts`; read-only metadata/counts/anomaly report, no PII/hash output |
| `npm run db:convert -- --source <sealed-copy> --target <new-path> --policy <reviewed-policy.json>` | `tsx scripts/convert-legacy.ts`; refuses same path or existing target, makes copy, baselines and converts only target |
| `npm run db:reconcile -- --source <sealed-copy> --target <converted-path>` | `tsx scripts/reconcile.ts`; nonzero exit on unresolved mismatch |
| `npm run db:restore-check -- --backup <backup-path> --target <new-restore-path>` | `tsx scripts/restore-check.ts`; refuses overwrite, verifies integrity and application readability |

Angle-bracket paths in this table are required operator-supplied paths, not safe defaults. Scripts resolve and print non-sensitive absolute file locations before acting and reject the configured operational legacy path as a writable target. Add Vitest, Playwright and tsx only to support the listed acceptance checks; avoid unrelated test frameworks.

## T01 — Database compatibility and migration rehearsal foundation

**Requirements:** F14. **Depends on:** none.

**Read:** `../../app_fastapi/config.py`, `../../app_fastapi/database.py`, `../../app_fastapi/main.py`, all four model files under `../../app_fastapi/models/`, `../../app_fastapi/services/report.py`, `../../app_fastapi/services/nota.py`.

**Create later:** `package.json`, lockfile, `tsconfig.json`, `prisma7.config.ts`, `prisma/schema.prisma`, `prisma/migrations/0_legacy/migration.sql`, conversion/integrity migrations, `lib/server/db.ts`, `lib/server/money.ts`, `scripts/inspect-legacy.ts`, `scripts/convert-legacy.ts`, `scripts/reconcile.ts`, `tests/migration.test.ts`.

**Produces:** a working Prisma database connection; `parseMoney(value: string): bigint`, `formatMoney(value: bigint): string`; reviewed schema and conversion policy. Inspection report includes actual schema, row counts, enum distributions, hash-format counts, duplicate identifiers, orphan links, fractional money and timestamp formats. No credential values or customer rows appear in the report.

- [ ] Obtain a consistent read-only backup and record source file identity/checksum and actual legacy timezone. If unavailable, create synthetic fixtures and label production migration evidence blocked; do not invent real counts.
- [ ] Treat `database/sparepart.db` as a read-only rehearsal copy pending confirmation as the authoritative source; legacy configuration points elsewhere. Preserve its recorded SHA-256 `B6431C22CD7385D780C5FE6B85BF97B08AD9CCAE98C55F02F2884BC07791D2BC` and do not modify it.
- [ ] Record the rehearsal findings without PII: 16 expected tables, `PRAGMA integrity_check` `ok`, FK violations at `service_jasa` rowid 2 and `service_sparepart` rowid 3, one branchless technician, and nine groups of duplicate normalized sparepart codes. Operator-approved resolution is required before accepted conversion or new constraints.
- [ ] Verify Node/package engine compatibility and SQLite native adapter on the deployment OS. Pin a mutually compatible supported package set; smoke-test Next.js build, Prisma connection and auth package import before feature work.
- [ ] Introspect the copy and reconcile it with the 16-table matrix in architecture. Preserve physical names and IDs; review missing/extra tables, indexes and nullable fields. Retain any additional actual tables until their purpose is resolved.
- [ ] Create the baseline from actual legacy schema, including indexes and foreign keys. Mark it applied only on the copy. Save generated SQL as UTF-8, avoiding PowerShell's legacy UTF-16 redirection behavior. Review the exact flags for the pinned Prisma major.

```powershell
# Future commands: DATABASE_URL must point to the disposable copied database.
npx prisma db pull
npx prisma validate
npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script --output prisma/migrations/0_legacy/migration.sql
npx prisma migrate resolve --applied 0_legacy
```

- [ ] Write a migration test using a synthetic legacy file containing every table, mixed hashes, duplicate same-value installments, a return, a top-up where nominal differs from cost, and timestamps straddling midnight. First show failure for an intentionally unmapped row/ambiguous link.
- [ ] Implement the copy conversion pipeline described in architecture. Stage converted money/date values, validate them, then rebuild SQLite tables with reviewed DDL where needed. Do not treat adding BigInt Prisma types as a data conversion. Add direct source links, initial payment, operation keys, normalized keys and sequence state.
- [ ] Matching cash entries requires branch/source/record evidence. Payment amount alone or substring receipt matches are insufficient; ambiguous mapping fails with record IDs for authorized operator review. Do not attach a guessed foreign key.
- [ ] Verify a fresh database and converted legacy fixture have identical target schema. `PRAGMA integrity_check` returns `ok`, `PRAGMA foreign_key_check` returns no rows. The source checksum is unchanged, target business-table counts and IDs match, and sums reconcile by branch/date after approved conversion.

```ts
// tests/migration.test.ts: exact minimum money assertions
expect(parseMoney("98000.25")).toBe(9800025n);
expect(() => parseMoney("NaN")).toThrow();
expect(() => parseMoney("-1")).toThrow();
expect(() => parseMoney("1.001")).toThrow();
expect(formatMoney(9800025n)).toBe("98000.25");
```

**Acceptance:** `npm test -- tests/migration.test.ts`, `npx prisma validate`, `npm run typecheck` pass. Conversion fails closed for anomalies, can rerun against a new target deterministically, and leaves the source unchanged. Real data approval remains required before T09 if only fixtures are available.

## T02 — Login, session compatibility and branch authorization

**Requirements:** F01 plus all protected boundaries. **Depends on:** T01.

**Read:** `../../app_fastapi/routers/auth.py`, `../../app_fastapi/dependencies/auth.py`, actual role checks in `../../app_fastapi/routers/master.py`.

**Create later:** `auth.ts`, `lib/server/passwords.ts`, `lib/server/access.ts`, `app/api/auth/[...nextauth]/route.ts`, `app/login/page.tsx`, `app/(workspace)/layout.tsx`, `tests/auth.test.ts`, `tests/access.test.ts`.

**Consumes:** Prisma User, money-independent domain IDs. **Produces:** `requireActor`, `readScope`, `writeBranch`, `requireRole` defined in architecture, plus `verifyPassword(password: string, storedHash: string): Promise<boolean>`.

- [ ] Create synthetic Werkzeug PBKDF2/scrypt and bcrypt reference hashes outside application data. Tests must reject wrong/malformed/unsupported hashes and inactive accounts, and accept Unicode passwords in supported formats.
- [ ] Implement Credentials lookup/verification and explicit JWT sessions using the selected release's API. Map the integer business user ID to auth string ID; keep user CRUD in Prisma, no adapter-created duplicate users.
- [ ] Add `authVersion` checks, 24-hour sessions, environment validation and trusted-origin configuration. Re-read current role and branch on protected requests. Test deactivation followed by reactivation, role changes and password changes against an existing JWT.
- [ ] Implement the exact PRD role matrix. Reject missing branch for non-admins and forged branch IDs. Every detail/lookup/export/action goes through this boundary.
- [ ] Configure bounded login throttling at the single-host ingress and verify it; use generic failures, no plaintext/password-hash logging. Add a logout POST; GET does not mutate.

```ts
// tests/access.test.ts, against the pure scope functions
expect(() => writeBranch({ id: 2, role: "kasir", branchId: 1 }, 2)).toThrow();
expect(() => readScope({ id: 3, role: "teknisi", branchId: null })).toThrow();
expect(writeBranch({ id: 1, role: "admin", branchId: null }, 2)).toBe(2);
```

**Acceptance:** auth/access tests and an actual HTTP sign-in/sign-out smoke pass with session cookies. Anonymous APIs return 401, disallowed roles 403, foreign-branch object lookup 404. Confirm a production-mode app can load the chosen auth/Prisma combination; mock-only login is insufficient.

## T03 — Branded workspace, master data and lookups

**Requirements:** F02 shell, F03, F04, F08 input surface, F13 scanner. **Depends on:** T02.

**Read:** `../DESIGN.md`, `../../app_fastapi/templates/base.html`, six master templates/partials under `../../app_fastapi/templates/`, `../../app_fastapi/static/css/app.css`, `../../app_fastapi/static/js/app.js`, `../../app_fastapi/routers/master.py`, `../../app_fastapi/routers/api.py`.

**Create later:** `app/layout.tsx`, `app/globals.css`, `components/app-shell.tsx`, selected `components/ui/*`, six master `page.tsx` files, `lib/server/master.ts`, `lib/server/actions/master.ts`, `components/barcode-scanner.tsx`, corresponding `app/api/*/route.ts`, `tests/master.test.ts`, `e2e/workspace.spec.ts`.

**Interfaces:** `saveCustomer(actor, {id?, branchId?, name, phone?, address?})`, `saveSparepart(actor, {id?, branchId?, code, name, buyPrice, sellPrice, stock})`, `saveWallet(actor, {id?, branchId?, name, defaultFee, openingBalance?})`; IDs numeric, money strings; all return persisted ID. Edits with no opening balance never overwrite wallet balance. Other master fields map one-to-one from architecture. `listMaster(actor, kind, {search,page,branchId?})` returns `{items,total,page,pageSize}` with pageSize 10. Branch/user writes require admin.

- [ ] Generate only used shadcn components and compile Tailwind CSS. Apply existing Marine Teal tokens and responsive layout; use local logo/initials. Do not copy HTMX scripts into React.
- [ ] Build six master pages and their validation/mutation actions. Preserve branch cap, active flags, uniqueness and referenced-row restrictions. Customers remain a lookup catalog with historical free-text transaction snapshots.
- [ ] Add filters/pagination via query strings, pending/error/empty states and accessible confirmation dialogs. Keep native input/date controls where sufficient.
- [ ] Preserve all five lookup routes and the scan route shape from `routers/api.py` (spareparts and code scan are separate handlers). Explicitly select safe DTO fields; never serialize User/password columns wholesale.
- [ ] Bundle scanner locally, support camera and image input plus manual code lookup; cancel camera streams when dialogs close. Filter technician options by active role and branch.
- [ ] Test admin/kasir/teknisi create/read/update/delete permissions and cross-branch IDs. Test three-branch limit under concurrent creation and uniqueness under simultaneous writes. Use FK-backed deletion rejection, not only a pre-delete count.

**Acceptance:** master tests and workspace E2E pass. All controls work at four PRD widths; filters survive refresh/back navigation. Users cannot leak another branch through scan/search. Wallet refill submits the command added in T06; until then its feature gate remains incomplete rather than simulated.

## T04 — Sales, stock, receipt allocation and manual debt

**Requirements:** F05, F10 manual debt. **Depends on:** T03.

**Read:** `../../app_fastapi/routers/transaction.py:345`, `../../app_fastapi/services/stock.py`, `../../app_fastapi/services/nota.py`, `../../app_fastapi/routers/finance.py:159`, `../../app_fastapi/tests/test_penjualan.py`, `../../app_fastapi/tests/test_stock.py`.

**Create later:** `lib/server/stock.ts`, `lib/server/nota.ts`, `lib/server/sales.ts`, `lib/server/cash.ts`, `lib/server/actions/sales.ts`, sales list/create/detail/print routes, `components/line-items.tsx`, `components/receipt.tsx`, `tests/sales.test.ts`.

**Consumes:** SaleInput and Actor in architecture. **Produces:** `createSale(actor,input)`, `deleteSale(actor,{id,operationKey})`, `createManualDebt(actor,{branchId?,customer,total,initialPayment,operationKey})`. Sale/create results are `{id,receipt}`; delete returns `{id}`. `deductStock(tx, branchId, sparepartId, quantity)` conditionally updates; `allocateNota(tx, branchId, prefix, businessDate)` returns receipt string. `tx` is the Prisma transaction client, never a new connection.

- [x] Test the PRD F05 numeric example against file-backed SQLite; query actual stock/items/cash/debt after committing. Add a negative-quantity failure and a two-item failure on the second item to prove rollback of the first.
- [x] Implement sequence allocation in the same transaction using an atomic upsert/increment; initialize from historical maximum suffix. Enforce receipt uniqueness and retain sequence rows after transaction deletion.
- [x] Parse/aggregate duplicate item IDs, enforce quantities/discount/payment limits, read prices server-side and store snapshots. Save the operation key and result atomically with all money/stock effects.
- [x] Create sale/debt UIs with pending state and retained form values. `lunas` pays exactly the total; kasbon DP must be within total. Empty line lists are allowed only through explicit manual-debt creation.
- [x] Implement deletion with dependency checks, stock restoration and removal of exact linked cash/history. Reject deletion if unresolved return dependencies or restoration failures remain.
- [x] Render sale receipt at the existing print path; authorization occurs before data rendering. Display snapshot prices, discount and paid/remaining values.

```ts
// Real-DB integration scenario: same operation key is reused intentionally.
const first = await createSale(actor, input);
const again = await createSale(actor, input);
expect(again.id).toBe(first.id);
// Assert database delta: one sale, two units deducted, one DP cash entry.
// Use a different key and parallel connections for the last-unit contention test.
```

**Acceptance:** sales tests pass including two independent connections competing for one item: exactly one success, final stock zero, one sale/cash effect, no duplicate receipt. Repeated key/different payload conflicts. Manual debt stores no items and reconciles initial payment.

## T05 — Repair lifecycle and printing

**Requirements:** F06, repair part of F13. **Depends on:** T04.

**Read:** service handlers and `_replace_service_items` in `../../app_fastapi/routers/transaction.py`, `../../app_fastapi/templates/service.html`, `../../app_fastapi/templates/struk_service.html`.

**Create later:** `lib/server/repairs.ts`, `lib/server/actions/repairs.ts`, service list/create/detail/print routes, `tests/repairs.test.ts`.

**Interfaces:** `saveRepair(actor,{id?,branchId?,customer,phone?,device?,problem?,technicianId?,jasaIds,parts,operationKey}) -> {id,receipt}`; `parts` uses `{sparepartId,quantity}`. `completeRepair(actor,{id,operationKey}) -> {id,status:"selesai"}`; `deleteRepair(actor,{id,operationKey}) -> {id}`. Status input is not arbitrarily client-settable.

- [x] Test intake stock deduction with no cash, completion cash once, and edit failure rollback. Test completed edits denied to non-admin and technician assignment validated by role/activity/branch.
- [x] Implement price snapshots, jasa profit, part profit and the two-state transition. Completion is conditional and cash-link uniqueness prevents duplicates, including requests with different operation keys.
- [x] On edit restore old parts, validate new branch/technician/parts, deduct replacements and sync completed cash atomically. Failure preserves old record, stock and cash.
- [x] On delete restore stock and remove exact completed cash. Implement all details/print controls, and retain the original customer/device/problem data.

**Acceptance:** repairs tests pass, including concurrent completion, branch move and insufficient replacement stock. One browser scenario covers intake -> detail -> edit -> complete -> print; both role restrictions and thermal print output are inspected.

## T06 — Top-ups and wallet cash coupling

**Requirements:** F07, F08, F11 automatic wallet cash. **Depends on:** T05.

**Read:** top-up handlers in `../../app_fastapi/routers/transaction.py:1600`, `../../app_fastapi/routers/master.py:1128`, `../../app_fastapi/tests/test_topup.py`, `../../app_fastapi/tests/test_edit_crud_features.py`.

**Create later:** `lib/server/topups.ts`, `lib/server/actions/topups.ts`, top-up list/create/detail routes, wallet refill/correction actions, `tests/topups.test.ts`.

**Interfaces:** `createTopUp(actor,input:TopUpInput)`, `editTopUp(actor,input:TopUpInput & {id:number}) -> {id,receipt}`; `deleteTopUp(actor,{id,operationKey}) -> {id}`; `refillWallet(actor,{walletId,amount,operationKey}) -> {id}`; `correctWallet(actor,{walletId,direction:"increase"|"decrease",amount,reason,operationKey}) -> {id}` (admin only). Cash direction is out for wallet increase, in for decrease.

- [x] Test F07 with nominal 100,000, cost 98,000 and selling price 102,000; assert exactly those distinct values and 4,000 margin. Then delete and prove the wallet restores 98,000.
- [x] Implement create/edit/delete with conditional balance deductions. Edit may change wallet/branch for admin; restoring old and deducting new cost and cash synchronization share a transaction.
- [x] Implement refill for all active roles in scope, producing equal cash-out. Limit definition editing to non-balance fields; route admin corrections through signed direction/positive amount and a reason.
- [x] Protect refill/adjustment cash rows from generic manual deletion. Test two concurrent top-ups exhausting a wallet, invalid amounts, accepted signed derived margin, and replayed refill key.

**Acceptance:** top-up tests and UI forms pass with no negative wallet balance, no loss of old state after failed edits, correct cash links and exactly one effect per operation key. Cashier refill works; cashier definition edit remains denied.

## T07 — Returns, installments and manual cash

**Requirements:** F09–F11. **Depends on:** T06.

**Read:** return handlers in `../../app_fastapi/routers/transaction.py`, `../../app_fastapi/routers/finance.py`, `../../app_fastapi/services/kas.py`, `../../app_fastapi/tests/test_kas.py`, `../../app_fastapi/tests/test_edit_crud_features.py`.

**Create later:** `lib/server/returns.ts`, `lib/server/receivables.ts`, finance action modules, return/receivable/cash pages and detail/history read handlers, `tests/finance.test.ts`.

**Interfaces:** `createReturn(actor,{branchId?,type:"pelanggan"|"supplier",referenceType?:"penjualan"|"service",referenceId?,sparepartId,quantity,amount,note?,operationKey}) -> {id,receipt}`; `deleteReturn(actor,{id,operationKey}) -> {id}`; `savePayment(actor,{id?,saleId,amount,operationKey}) -> {id}`; `deletePayment(actor,{id,operationKey}) -> {id}`; `editDebt(actor,{id,customer,total,initialPayment,operationKey}) -> {id}`; `createManualCash(actor,{direction:"in"|"out",branchId?,amount,description,operationKey}) -> {id}`; `deleteManualCash(actor,{direction,id,operationKey}) -> {id}`.

- [x] Test customer return/refund and supplier return/no-cash behavior. Reject invalid enum, cross-branch reference, excessive linked return quantity and cancellation when returned stock was already consumed.
- [x] Implement return effects and direct refund linkage. Repeated reversal cannot restore stock twice. Preserve legacy optional references; do not require invented supplier/customer tables.
- [x] Implement payment addition/edit/deletion and total/DP edits from stored initialPayment plus exact history. Two installments of identical amount must update/delete different linked cash rows by payment ID.
- [x] Protect item-backed sales from arbitrary debt-total edits that contradict item totals: allow customer/initial-payment corrections; total editing is for itemless manual debts. This is an explicit correction of the old generic total-edit path.
- [x] Implement manual cash forms and origin-based deletion policy. Preserve source labels for UI but do not infer permissions from descriptions.
- [x] Exercise paid -> reopened debt after payment deletion, overpayment rejection, repeated concurrent payment against the last outstanding balance and transaction rollback on cash failure.

**Acceptance:** finance tests pass with exact balances/history/cash links. The browser covers add/edit/delete payment and both return types. Delete any automatic cash row through the generic endpoint and confirm rejection with no balance changes.

## T08 — Dashboard, reports, parity and browser acceptance

**Requirements:** F02, F12, F13 plus all UI parity. **Depends on:** T07.

**Read:** `../../app_fastapi/routers/dashboard.py`, `../../app_fastapi/services/report.py`, `../../app_fastapi/routers/finance.py:1051`, `../../app_fastapi/templates/dashboard.html`, `../../app_fastapi/templates/laporan.html`, both receipt templates and existing tests under `../../app_fastapi/`.

**Create later:** `lib/server/reports.ts`, dashboard/report pages, `/dashboard` alias, `/laporan/export/route.ts`, `tests/reports.test.ts`, `e2e/transactions.spec.ts`, `e2e/print.spec.ts`.

**Interfaces:** `getReport(actor,{branchId?,from,to}) -> {summary,transactions,currentStock}` where dates are business-calendar `YYYY-MM-DD`, input `to` is inclusive, and server uses the half-open end instant. Monetary output is decimal strings. `getDashboard(actor,{branchId?})` returns existing metric names plus refresh timestamp; no shared user-data cache.

- [x] Translate report formulas exactly from source, including manual debts and in-progress service revenue. Label current stock valuation and avoid calling stored margin after-expense net profit. The PRD's accounting semantics govern any wording clarification.
- [x] Build fixtures with sale, discount, debt/DP, repair before/after completion, top-up, return, manual cash and two branches crossing day/month boundaries. Compare legacy report results on isolated equivalent legacy fixtures with target results under the approved conversion policy.
- [x] Implement dashboard refresh preserving branch/filter state, reports and semicolon CSV. Escape separators/newlines/quotes correctly and neutralize formula-like user text (`=`, `+`, `-`, `@`) in CSV text columns; numeric amounts remain numeric fields.
- [x] Audit every page/control against F01–F14: menus, form fields, lookup failures, scanner denial/image path, add/remove lines, pending/double submission, dialogs, histories, filters, paging, deletion and print. There are no unimplemented clickable controls.
- [ ] Run four viewport sizes, keyboard/focus/label checks, both receipt print previews and offline/CDN-disabled asset loading for installed assets. Use the actual selected device/browser for camera and physical printer acceptance; record environmental limits explicitly.

**Acceptance:** report tests and all E2E pass. Same fixture produces matching daily/monthly/UI/CSV aggregates after documented conversion. Browser inspections pass at all four widths. Existing Python test results are supplemental; they cannot replace these Next.js checks.

## T09 — Production rehearsal, acceptance and cutover

**Requirements:** F14, all nonfunctional/release gates. **Depends on:** T08.

**Create later:** `scripts/restore-check.ts`, deployment container/service configuration for the chosen host, operational runbook, release evidence under `docs/`.

- [x] Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run build` against the locked dependencies. Record exact commands, package versions and failures/skips. Test production start and persistent data after restart.
- [ ] Rehearse source backup -> baseline -> conversion -> integrity -> row/ID/value/link reconciliation -> authenticated parity checks using a recent production-sized copy. All 16 legacy tables reconcile; new integrity tables are counted separately. No unresolved duplicate receipts, orphans, unknown enums, money/date ambiguity or cash-link ambiguity can pass.
- [ ] Exercise ten-client contention on the actual deployment OS/SQLite driver, last-item and last-wallet balance races, simultaneous payments/completion and response-loss replay. Verify p95 targets and zero invariant violations rather than merely successful HTTP statuses.
- [ ] Restore a verified backup into a new path and start the app against it. Demonstrate the proposed <=60-minute recovery target and <=1-hour backup age. Confirm backup includes committed WAL state.
- [ ] Prepare a concrete cutover report: parity matrix, reconciliation totals, conversion exceptions/resolutions, timings, package versions, backup location, responsible operator and rollback point. Obtain operational go-live approval for that report; document creation itself needs no such approval.
- [ ] At approved cutover, stop old writes and verify the freeze, take the final consistent backup, rerun the already-rehearsed conversion/reconciliation, deploy Next.js and check login/read paths before opening writes. Keep the old app/database frozen. Force fresh login.
- [ ] If checks fail before new writes, restore old traffic to the frozen legacy database. After any new writes, freeze and preserve the new database; repair forward or reconcile a reverse export. Never throw away accepted new transactions by restoring an old snapshot.
- [ ] Observe one full business-day close: sales, repairs, wallets, outstanding debt and cash totals reconcile; restore backup remains usable. Archive the old runtime only after owner acceptance and retention requirements are met.

**Definition of Done:** F01–F14 pass; no open integrity/auth defects or unimplemented UI controls; all data exceptions resolved with evidence; production build and real SQLite tests pass; role/browser/print checks and cutover/restore rehearsal are recorded. Live cutover is complete only after the post-switch business-day close, not when these plans are saved.

## Planning verification recorded

This package is based on source inspection and Luna exploration, not a live target-stack deployment. No production data was opened or migrated by the parent. Luna's reported legacy suite result is 125 passed with eight asyncio-marker warnings. Document validation checks required filenames, local evidence links, requirement/task coverage and whitespace; these checks do not claim implementation readiness of untested package versions or unknown production data.
