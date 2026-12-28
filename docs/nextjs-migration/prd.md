# J-Sparepart migration PRD

Date: 2026-09-09. Status: planning complete; implementation has not started.

## Outcome and scope

Replace the FastAPI/Jinja2/HTMX application with one Next.js application using NextAuth, Prisma, SQLite, shadcn/ui, and Tailwind CSS. Preserve operational data, Indonesian terminology, existing usable workflows, and the Marine Teal visual system. Deliver a deployable replacement after feature parity, database reconciliation, and recovery rehearsals pass.

This package contains [the implementation plan](plan.md), [delivery roadmap](roadmap.md), and [technical architecture](architecture.md). Those documents describe future work, not an implemented migration.

Planning acceptance: all four requested files exist in this new folder; each product requirement below maps to implementation tasks and release gates; every source model and workflow has a migration destination; assumptions and known defects are explicit. No application or production database changes are part of this planning task.

## Evidence and product baseline

The target scaffold root has no Git metadata. Legacy commit `2e28f7a` belongs to the nested `app_fastapi/.git`; it identifies the legacy baseline together with that nested working tree's uncommitted UI changes, not the target root. Luna performed a read-only backend audit; the parent reviewed models, transaction/finance logic, auth, target-stack documentation, and the existing design/planning documents. Source takes precedence over stale README future-work checklists.

| Evidence | What it establishes |
|---|---|
| [Models](../../app_fastapi/models/) | 16 business tables, three roles, branch ownership, float money, price snapshots |
| [Master routes](../../app_fastapi/routers/master.py) | Six master-data modules, maximum three branches, global services catalog |
| [Transactions](../../app_fastapi/routers/transaction.py) | Sales, repair intake/edit/completion, top-ups, returns and reversal behavior |
| [Finance](../../app_fastapi/routers/finance.py), [reports](../../app_fastapi/services/report.py) | Manual receivables, installment corrections, cash and report formulas |
| [Auth](../../app_fastapi/routers/auth.py), [permissions](../../app_fastapi/dependencies/auth.py) | Username/password login, active-user lookup, legacy hashes |
| [Design](../DESIGN.md), [templates](../../app_fastapi/templates/) | Marine Teal layout, responsive controls, lookup/scanner/receipt interactions |
| [Existing tests](../../app_fastapi/tests/) | Regression examples; prior QA claims are not new migration verification |

Luna reported `pytest -q`: 125 passed, eight unknown asyncio-marker warnings during this exploration. Tests rely heavily on mocks; this is not evidence of concurrency, real SQLite integrity, or target-stack behavior. The actual production database, data volume, hash distribution, deployment host and physical printers were not inspected in this planning pass.

The verified installed target contract is Next.js 16.3.4, React 19.2.8, Prisma 7.10.0 with `prisma7.config.ts`, and next-auth 4.24.15 using v4 APIs. Auth.js v5 examples are outside this contract.

`database/sparepart.db` is a rehearsal copy pending confirmation as the authoritative source; legacy configuration points elsewhere. Its recorded SHA-256 is `B6431C22CD7385D780C5FE6B85BF97B08AD9CCAE98C55F02F2884BC07791D2BC`. The PII-free rehearsal found 16 expected tables, `PRAGMA integrity_check` `ok`, two FK violations (`service_jasa` rowid 2 and `service_sparepart` rowid 3), one branchless technician, and nine groups of duplicate normalized sparepart codes. These anomalies block accepted conversion and new constraints until an operator approves their resolution.

## Users and access

Keep `admin`, `kasir`, and `teknisi`; do not silently turn the technician into a read-only role. Every non-admin requires an assigned branch. Missing branch fails closed. Admin may read all branches and must select one for branch-specific creation.

| Capability | Admin | Kasir | Teknisi |
|---|---|---|---|
| Branch and user management | All | Denied | Denied |
| Customers | All branches | Own branch CRUD | Own branch CRUD |
| Sparepart and wallet definitions | All branches CRUD | Read own branch | Own branch CRUD |
| Wallet balance refill | All branches | Own branch | Own branch |
| Global jasa catalog | CRUD | Read | Read |
| Sales, top-ups, returns, receivables, cash, reports | All branches | Own branch | Own branch |
| Repair intake, completion, deletion | All branches | Own branch | Own branch |
| Edit completed repair | Allowed | Denied | Denied |

This preserves route-level capabilities while closing branch-ownership defects. Hiding buttons is supplemental; authorization also protects search, scans, details, print, CSV, and every mutation. Protect the final active administrator from deletion/deactivation or role removal.

## Functional requirements

| ID | Requirement and acceptance example | Plan tasks |
|---|---|---|
| F01 | Existing active users sign in by username/password; inactive users fail; logout invalidates the browser session; role/deactivation/password changes affect existing sessions. Never require an email/OAuth account. | T02 |
| F02 | Dashboard retains actual sales/service/top-up, profit, cash and receivable metrics; branch selection persists during 30-second refresh. No invented charts or metrics. | T03, T08 |
| F03 | Cabang and Users CRUD, search, paging, activation and assignment; maximum three total branch records as currently enforced, including inactive records. Concurrent creation cannot bypass the limit. | T03 |
| F04 | Customers, spareparts, jasa and wallets retain forms, filters, paging and safe deletion. Sparepart codes and wallet names are unique within branch under the declared normalization. Global jasa remains global. Referenced stock/catalog/users/branches cannot be deleted. Customer deletion preserves free-text transaction history. | T03 |
| F05 | Sales support multiple items, duplicate-item aggregation, stock checks, discount, `lunas` and `kasbon`/DP, details, receipt and full reversal. Example: two parts at Rp150,000, cost Rp100,000 each, Rp10,000 discount and Rp50,000 DP => total 290,000, profit 90,000, debt 240,000, stock -2, cash +50,000. | T04 |
| F06 | Repairs support customer/phone/device/problem, optional technician, jasa and part lines, intake stock deduction, item replacement, details, receipt and completion. Status flow is `proses` -> `selesai` -> `dibayar`; completion posts no cash and payment posts cash once. Admin editing a paid repair updates its linked cash. | T05 |
| F07 | Top-up nominal is the receipt label; `modal_server` is wallet cost; `harga_jual` is cash received; `biaya_admin = harga_jual - modal_server`. Example nominal 100,000, cost 98,000, price 102,000 => wallet -98,000, cash +102,000, margin 4,000. Edit/delete reverses cost, never nominal. | T06 |
| F08 | Wallet refill increases wallet balance and creates equal cash-out in one transaction, including cashier access. Definition edits cannot silently bypass this flow for balance changes. | T03, T06 |
| F09 | Customer returns add stock and refund cash; supplier returns deduct stock with no automatic cash payment. Keep optional original-sale/service reference and notes. Cancellation reverses the complete effect or fails without changes. | T07 |
| F10 | Piutang supports manual itemless receivable creation, total/DP edits, installments, installment edit/delete, history, details and receivable deletion. `paid = initialPayment + sum(installments)`, `remaining = total - paid`. Equal-value installments link to distinct cash entries. | T04, T07 |
| F11 | Manual cash-in/out creation and permitted deletion remain. Automatic sales/service/top-up/payment/refill/refund cash cannot be deleted independently of its source operation. | T06, T07 |
| F12 | Daily/monthly report and semicolon CSV preserve current aggregation meaning, branch/date filters and current stock valuation. UI and CSV agree for the same reporting interval. | T08 |
| F13 | Barcode camera and image scanning plus typed-code fallback work; branch-aware lookups return only authorized results. Sales and service receipts render without the app shell and print with unchanged business data. | T03–T05, T08 |
| F14 | All existing records, identifiers, customer text and price snapshots survive migration; unknown data is reported, never silently discarded. Fresh and migrated databases yield the same target schema. | T01, T09 |

Sales has no general edit route today; keep deletion/recreation and the existing receivable corrections rather than inventing sales editing. Returns have create/delete, not a full edit workflow. Design-only service tabs such as waiting-for-part and collected are excluded until backed by an explicitly requested domain change.

## Rules that deliberately correct defects

1. All quantities are positive integers; money inputs are finite nonnegative decimal values with at most two decimal places, except derived profit may be negative. Sales discounts cannot exceed subtotal; payment cannot exceed remaining debt. Top-up cost and sale price must be positive; legitimate below-cost sales/top-ups remain possible with a visible loss warning. No negative quantity can replenish stock.
2. Non-admin users cannot edit another branch's customers, stock or wallets. Technician assignment must reference an active technician in the selected branch. Changing branch on a transaction edit revalidates every referenced entity and reconciles both branches atomically.
3. GET requests never delete, log out or complete transactions. Use protected POST actions and confirmations. Old destructive URLs render a safe confirmation or return method-not-allowed.
4. Reversal failure rolls back the entire operation; never delete a transaction after swallowing a stock error. Return deletion with insufficient stock is rejected.
5. Use direct links for automatic cash. Description substring matching and amount-based matching are not acceptable identifiers. Historical ambiguous links require operator reconciliation before enabling corrections.
6. Referenced master rows are protected; deactivate users/branches where supported. Customer deletion does not query a nonexistent `Penjualan.pelanggan_id` or erase receipt customer text.
7. Wallet definition edits allow name/default admin fee; starting balance is allowed only during creation. Existing balance changes use refill or an admin correction with an associated cash effect and reason. This intentionally closes the current untracked-balance-edit path.
8. Receivable total edits apply to itemless manual debts. Item-backed sales allow customer/initial-payment corrections but cannot have totals overwritten independently of their item snapshots; this closes the current generic debt-edit inconsistency.

Reports preserve legacy accounting semantics at launch: revenue includes sales totals (including itemless manual receivables), all service records in the interval even if still `proses`, and top-up selling totals. Profit uses stored sale/repair margins and top-up `biaya_admin`; operating cash-out is not subtracted from that profit metric. Historical stock valuation is not available: show current stock valuation explicitly. Changing recognition/accounting policy is a separate product decision.

## Experience and nonfunctional acceptance

- Use [DESIGN.md](../DESIGN.md) as visual truth: primary `#087C8C`, dark brand `#153B50`, background `#F4F8F8`, white surfaces, Inter, tabular money, existing density and sidebar layout. shadcn supplies primitives, not a replacement brand.
- Indonesian labels and IDR formatting; preserve existing customer/device/receipt wording. Focus-visible controls, programmatic labels, keyboard dialogs with focus return, text-plus-color statuses and reduced motion are required.
- Validate all workflows at 390, 768, 1366 and 1440 px. No page-level horizontal overflow; tables may scroll within labeled containers. Preserve form values on validation/network failure.
- SQLite transactions, foreign keys and conditional updates prevent overselling and partial commits. A repeated submission with the same operation key has exactly one financial effect.
- Private pages/data must never be shared between sessions through caching. Database files, hash values and secrets are never browser assets or log payloads.
- Proposed pilot capacity: three branches, ten simultaneously active staff. On an agreed production-like machine with a sanitized 100,000-line transaction fixture, p95 list/detail <=1.5 seconds and write completion <=2 seconds under ten clients; no lost/double writes. These are acceptance targets, not measured current performance.
- Persistent single-host storage with tested backup/restore. Proposed recovery targets: RPO <=1 hour, RTO <=60 minutes; adjust only with owner agreement and documented replacement targets before cutover.

## Assumptions and release decisions

| Decision | Planning default | Resolution gate |
|---|---|---|
| Hosting | One long-running Node server on a host with local persistent disk and HTTPS | T01 proves SQLite/native adapter installation on actual OS; no ephemeral serverless disk |
| Deployment | Build at the current scaffold root; full cutover after parity, no shared live writer | T09 rehearses downtime and recovery |
| Timezone | `APP_TIMEZONE=Asia/Makassar` provisionally; source mixes UTC defaults and local `datetime.now()` | T01 obtains actual legacy host timezone and branch reporting policy; no guessed timestamp conversion |
| Currency | Fixed scale 100 integer minor units, display ordinary whole rupiah when exact | T01 reports fractional/nonfinite/overflow values and rounding exceptions before conversion |
| Auth release | next-auth 4.24.15 Credentials + JWT using v4 APIs | T02 verifies the installed release/peer/runtime combination; do not mix v4/v5 examples |
| Branch scope | Three-branch operational app, not multi-company SaaS | Broader tenancy is out of scope |

These assumptions permit planning to finish. An unavailable source database, unresolved money/timezone conversion, ambiguous cash link or incompatible package combination blocks the affected implementation/cutover gate, not production of this package.

## Out of scope

No app implementation in this task. No OAuth/registration/passwordless product flows, PostgreSQL, Redis, microservices, distributed SQLite, offline synchronization, new repair statuses, accounting redesign, supplier purchasing module or blanket replacement of transaction history with a new ledger system.
