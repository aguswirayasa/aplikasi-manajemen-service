# J-Sparepart migration roadmap

Date: 2026-09-09. Status: M0–M5 and all locally executable M6 gates are implemented and verified through 2026-09-14, except physical camera/printer and supported-browser acceptance. Local M6 evidence covers a 100,000-line restore/restart, ten-client read/write load, last-item/last-wallet races, simultaneous payments/completion, and response-loss replay; actual-host rehearsal, production-data reconciliation, cutover, and observation remain open. M1 production-data acceptance remains open until the recorded rehearsal anomalies receive operator-approved resolutions.

Reconciled target contract: build at the current scaffold root with Next.js 16.3.4, React 19.2.8, Prisma 7.10.0 and `prisma7.config.ts`, plus next-auth 4.24.15 v4 APIs. The target root has no Git metadata; legacy commit `2e28f7a` belongs to nested `app_fastapi/.git`.

Read [PRD](prd.md) for required behavior, [architecture](architecture.md) for contracts/data decisions, and [plan](plan.md) for executable task checklists.

## Delivery milestones

These are sequencing estimates for one engineer familiar with the domain, not calendar commitments. Each range includes implementation and its focused checks; unknown production data or package compatibility can add work. Do not advance on the strength of a mock or screenshot alone.

| Milestone | Tasks | Depends on | Rough effort | Exit gate |
|---|---|---|---|---|
| M0: planning package | This folder | Luna audit + source/docs review | Complete | Four linked documents, source mapping, explicit assumptions and acceptance gates |
| M1: compatible database and auth | T01–T02 | M0 | 4–7 engineer-days | Pinned supported stack; fresh and converted fixture schemas match; compatible password login; role/branch/session tests pass |
| M2: usable shell and master data | T03 | M1 | 3–5 days | Six master modules, real CRUD/permissions, responsive Marine Teal shell and scoped lookups/scanner; refill acceptance waits for M4 |
| M3: sales and repair operations | T04–T05 | M2 | 5–8 days | Real stock/cash atomicity, duplicate protection, receipt numbering, debt creation, repair lifecycle and both receipts |
| M4: wallets and finance | T06–T07 | M3 | 4–7 days | Top-up cost semantics, refill coupling, returns, exact installment links, manual cash and complete reversal tests |
| M5: reports and complete parity | T08 | M4 | 3–5 days | Dashboard/report/CSV agreement, all F01–F14 UI paths audited, browser/print gates complete |
| M6: operational release | T09 | M5 | 2–4 days plus observation | Real-data rehearsal, reconciliation, load/restore evidence, approved cutover and one business-day close |

Indicative total: 21–36 engineer-days plus any data remediation and deployment access lead time. Re-estimate after M1 against actual data quality, host compatibility and fixture coverage.

## Milestone definitions

### M1 — Prove compatibility before porting features

Deliver the 16-model schema, reversible copy-based conversion pipeline, hash-format compatibility tests and fresh-session auth/branch guards. Resolve actual timezone and currency precision before asserting real-data parity. Verify the selected NextAuth release and Prisma/native adapter work with the pinned Next.js/Node versions.

Gate: successful login with every supported synthetic hash family, revoked user rejected on next protected request, source copy unchanged, zero orphan/unknown conversion failures on the accepted rehearsal set. `database/sparepart.db` remains a rehearsal copy pending confirmation as authoritative because legacy configuration points elsewhere. Its recorded SHA-256 must remain unchanged. The current rehearsal has 16 expected tables and integrity check `ok`, but two FK violations (`service_jasa` rowid 2 and `service_sparepart` rowid 3), one branchless technician, and nine groups of duplicate normalized sparepart codes block accepted conversion/constraints until operator-approved resolution. Production data not available means the fixture gate can pass but real-data acceptance stays pending.

### M2 — Staff can navigate and manage catalogs

Deliver six master pages, shared controls and lookup endpoints. Preserve admin-only branch/user/jasa changes, cashier read-only inventory definitions, technician branch-scoped inventory changes, and the three-branch rule. Keep deliberate access corrections visible in the PRD. Do not use UI hiding as the authorization test.

Gate: direct requests with another branch's IDs fail; referenced master deletions fail; form values survive errors; no accidental balance mutation through wallet-definition editing. Refill UI must not be called complete until M4 validates its cash effect.

### M3 — Cashier and repair workflows are transaction-safe

Deliver sales, manual debt, repairs and print routes. Stock intake/edit/reversal and cash completion have real SQLite tests. Receipt sequence cannot duplicate after concurrent requests or historical deletions. Transaction retry uses durable operation keys.

Gate: compete for the last unit with two independent database connections; only one operation commits. Repeat repair completion and response-loss retries; only one cash entry exists. Both receipts preserve IDs and snapshot prices.

### M4 — Wallet and finance operations reconcile

Deliver top-up cost/revenue/nominal separation, wallet refill/correction cash coupling, customer/supplier returns, receivable/payment corrections, and manual cash rules. Replace amount/description-based identity with direct links.

Gate: equal-valued payments remain distinguishable; top-up reversal restores actual cost; insufficient-stock return cancellation leaves everything unchanged; automatic cash cannot be removed independently; no negative stock/wallet/debt balance from concurrent commands.

### M5 — Complete product parity

Deliver all report modes, semicolon export and dashboard refresh with agreed accounting/date semantics. Audit each control and route, not just visible page structure. Use desktop/mobile screenshots and interactive browser checks together.

Gate: legacy/target fixture comparison matches after approved currency/time conversion; no unresolved page controls; camera/manual scanner fallbacks, authentication failures, empty/loading/error states and receipts are checked on supported browsers.

### M6 — Rehearse, switch and observe

Use a recent real backup for final rehearsal. Freeze legacy writes before the final copy. Migration runs only on a new target file. Require integrity, schema, ID/count, money/stock/debt and cash-link reconciliation before opening Next.js writes.

Gate: production build on locked dependencies, ten-client integrity/load test, restored backup usable within recovery target, approved cutover evidence, and one reconciled business-day close after switching. Keep the frozen legacy system until acceptance.

## Release checklist and ownership

| Gate | Responsible role | Evidence required |
|---|---|---|
| Stack compatibility | Implementer | Exact versions/Node engine; production build and real adapter/auth smoke |
| Data interpretation | Data owner + implementer | Actual timezone, rounding policy, anomaly resolutions, no guessed associations |
| Behavior parity | Implementer + shop operator | F01–F14 acceptance matrix, verified role interactions and receipts |
| Transaction integrity | Implementer/reviewer | Real SQLite rollback/concurrency/idempotency tests and linked cash assertions |
| Operations | Deployment operator | Persistent disk, TLS, secrets, backup retention, successful timed restore |
| Go-live | Product/data owner | Concrete final reconciliation/cutover report approved before changing traffic |

People are roles rather than invented named assignees. Planning does not require the user's response to assign them; implementation must identify the actual data and deployment owners before M6.

## Risks and stop conditions

| Risk | Required handling | Blocks |
|---|---|---|
| Undocumented physical schema or unavailable real database | Audit a consistent copy; retain unknown tables and report differences | Real-data M1/M6 gate |
| Float rounding or UTC/local date ambiguity | Per-field conversion policy, row/aggregate differences and owner resolution | Real-data conversion |
| Duplicate receipts, dangling FKs or ambiguous historical cash links | Produce record-ID exception report; resolve on target with documented mapping, no guessing | Integrity constraints/cutover |
| Auth prerelease/peer mismatch or native driver failure | Pin verified supported versions and update version-specific design; do not bypass auth/transactions | M1 |
| SQLite contention exceeds proposed capacity | Tune short transactions/indexes/busy handling and rerun; if still failing, obtain a scoped hosting/database decision | M6; no silent database substitution |
| External caller depends on old HTMX/write endpoint | Identify caller and migrate explicitly; retained browser read URLs are not a promise of write-API compatibility | Affected route retirement |
| Printer/camera or deployment access unavailable | Record unverified environment and keep that gate open | M5 physical-device/M6 operational acceptance |
| Defect after new production writes | Freeze, preserve new DB, repair forward or reconcile reverse export | Safe restart; old snapshot alone is not lossless rollback |

## What remains intentionally deferred

OAuth, new repair states, normalized customer-to-transaction foreign keys, supplier purchasing, true historical stock valuation, new accounting recognition rules, multi-company tenancy and distributed deployment are not migration milestones. Add them only through a separate requirement after parity. Existing data/authorization defects listed in the PRD are part of this migration and are not deferred.
