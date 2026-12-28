# T08 UI/control parity matrix

Audit date: 2026-09-14

The audit uses the production Next.js build served by e2e/serve.mjs, its disposable
SQLite fixture, Playwright Chromium, and widths 390, 768, 1366, and 1440 pixels.
The rehearsal and operational databases were not opened.

## Status contract

- PASS: automated local evidence covers the route/control.
- PARTIAL: the locally testable portion passes, but an identified manual or
  production gate remains.
- EXTERNAL: the repository cannot honestly establish the gate, such as physical
  hardware or an unsupported browser.

## Evidence key

| Key | Exact automated test and scope |
|---|---|
| W1 | e2e/workspace.spec.ts — admin exercises every master route at all acceptance widths; for all six pages at 390/768/1366/1440 it uses search/reset, asserts the exact branch-filter contract, follows required page 2 (and proves Cabang cannot paginate because of its three-branch cap), opens/cancels edit and delete with focus return, fills/toggles every create field, exercises the scanner dialog and wallet balance forms, and checks navigation/layout. |
| W2 | e2e/workspace.spec.ts — admin can use filters, CRUD, native constraints, scanner, and focus-safe forms; covers filters, customer CRUD, retained invalid values, pending submit, scanner denial/image/manual paths, Escape, and focus. |
| W3 | e2e/workspace.spec.ts — admin completes create, update, and delete through every remaining master form; covers branch/user activation, remaining master CRUD, and referenced-delete failure. |
| W4 | e2e/workspace.spec.ts — cashier stays read-only while technician CRUD and branch lookup remain scoped; covers role visibility and authorized/foreign lookup and scan responses. |
| W5 | e2e/workspace.spec.ts — parity audit covers master paging/reset and login/logout controls; covers paging, browser back, reset, invalid/correct login, menu logout, and post-logout redirect. |
| T1 | e2e/transactions.spec.ts — cashier completes the M3-M4 transaction flows with protected automatic cash; covers sales, optional-technician service intake/completion, completed-service admin edit with linked-cash correction, top-up/refill, receivable DP/payment edit/delete, customer/supplier returns, manual cash, receipts, deletion/reversal, and protected sale/service/top-up/payment/refund/refill cash rows. |
| T2 | e2e/transactions.spec.ts — parity audit covers empty lines, operation filters, lookup failure, history, and cash-out controls; covers empty/removed lines, unknown lookup, filters/reset, history, payment-dialog cancellation/focus/pending, pending cash-out, and deletion. |
| T3 | e2e/transactions.spec.ts — parity audit covers duplicate sale lines, discount, and kasbon DP controls; adds three line actions, verifies duplicate quantity aggregation, discount, DP mode, total, detail, and reversal. |
| T4 | e2e/transactions.spec.ts — parity audit exercises every transaction list and add control at acceptance widths; a disposable >10-row fixture makes page 2 mandatory on every operation list, while an explicit per-route capability map requires or forbids edit, print, completion, and delete controls. At 390/768/1366/1440 it clicks every operation nav destination, uses every filter/reset, follows page 2, opens detail/print/edit/delete/add controls, fills every add-form field, adds/removes line items, checks camera denial and focus return, and proves no horizontal overflow. |
| T5 | e2e/transactions.spec.ts — parity audit retries payment deletion after a route-induced failure; reuses the prior payment operation key to provoke the real server idempotency error, verifies the existing AlertDialog stays open with retry enabled, then retries with the original key and verifies the payment/cash balance is restored. |
| R1 | e2e/reports-print.spec.ts — dashboard, report, CSV, offline assets, and branch authorization agree; covers dashboard/report at all widths, branch persistence, daily/monthly selection, semicolon CSV, invalid date, and authorization. |
| R3 | e2e/reports-print.spec.ts — dashboard refreshes its timestamp on the 30-second timer and preserves branch; accelerates only the browser timer and polls the server timestamp while cabang_id remains selected. |
| R2 | e2e/reports-print.spec.ts — sale and service receipts stay shell-free in print media; covers both print routes at mobile/desktop widths in emulated print media. |
| L1 | e2e/release.spec.ts — ten authenticated clients meet the local read latency target; covers health, authenticated reads, and ten-client local concurrency. |
| U | Vitest evidence in tests/auth*.test.ts, tests/access.test.ts, tests/master*.test.ts, tests/sales.test.ts, tests/repairs.test.ts, tests/topups.test.ts, tests/finance.test.ts, tests/reports.test.ts, tests/report-refund.test.ts, tests/migration.test.ts, and tests/restore-check.test.ts. |

## F01-F14 requirements

| Requirement | Exact route/control audited | Evidence | Status |
|---|---|---|---|
| F01 — username/password sign-in, inactive denial, session invalidation, and role/deactivation/password effects | /login Username, Password, Masuk; /users active control; user menu Keluar; protected /dashboard | W3 directly deactivates a user and proves browser login denial before reactivation; W4 proves role visibility; W5 proves invalid login, logout, and protected redirect; U covers session/access edge cases | PASS |
| F02 — actual sales/service/top-up, profit, cash and receivable metrics with branch persistence and refresh | /dashboard branch select/Terapkan, KPI and operations modules, refresh boundary | R1, R3, U reports tests | PASS |
| F03 — Cabang and Users CRUD, search, paging, activation, assignment, and three-record cap | /cabang and /users sheets, search, branch/role selects, active checkboxes, pagination | W1 requires every Cabang/User control at all four widths and a real User page 2 while asserting Cabang has no pagination under its three-record cap; W2/W3 commit CRUD/activation/assignment and safe-dialog paths; W5 covers back navigation; U covers cap/concurrency | PASS |
| F04 — customer/sparepart/jasa/wallet forms, filters, paging, safe deletion, branch uniqueness, and referenced protection | /pelanggan, /sparepart, /jasa, /wallet sheets, filters, pagination, dialogs, barcode and wallet-balance fields | W1 requires every rendered control and real page 2 on each route at all four widths; W2/W3 commit CRUD, scanner, validation and referenced-delete paths; W4 covers role/branch restrictions; U covers uniqueness and paging data behavior | PASS |
| F05 — multi-item sale, duplicate aggregation, stock/discount, lunas/kasbon-DP, detail, receipt, and reversal | /penjualan/tambah fields; /penjualan detail, Hapus, print; /penjualan/detail/[id] | T1, T2, T3, U sales tests | PASS |
| F06 — repair intake, technician/jasa/part lines, stock deduction, completion, detail, receipt, and completed-edit cash correction | /service/tambah; /service detail, Edit, Selesaikan service, Tandai sudah dibayar, Hapus, Cetak; /service/detail/[id] | T1 leaves Teknisi unassigned on intake, completes the service without cash, marks it paid, switches to admin, edits the paid service, verifies the detail/problem and total change, and verifies the linked service cash amount is corrected and protected; T4 exercises technician select/jasa/line controls at all widths; U covers stock and repair invariants | PASS |
| F07 — top-up nominal/cost/price, signed admin fee, and atomic edit/delete reversal | /topup/tambah; /topup detail, Edit, Hapus; /topup/detail/[id] | T1, U topups tests | PASS |
| F08 — atomic wallet refill, equal protected cash-out, and no balance-changing definition edit | /wallet refill form; /kas-keluar protected Refill Wallet row; wallet edit sheet | T1, W1, W4, U topups/master tests | PASS |
| F09 — customer refund and supplier return, optional reference/notes, stock/cash reversal | /retur/tambah type/reference/part/quantity/value/note; /retur detail and Hapus; /retur/detail/[id] | T1, U finance tests | PASS |
| F10 — manual itemless receivable, total/DP edits, installments, history, payment edit/delete, and deletion | /piutang/tambah; /piutang detail/payment form/Hapus; /piutang/history/[id]; /piutang/detail/[id] | T1, T2, U finance tests | PASS |
| F11 — permitted manual cash-in/out deletion and protected automatic source cash | /kas-masuk/tambah, /kas-keluar/tambah, list Hapus controls, source-linked rows | T1 directly checks protected sale, service, top-up, payment, refund, and wallet-refill rows alongside manual cash deletion; T2 checks manual cash-out pending/cancel/delete; U covers source-link invariants | PASS |
| F12 — daily/monthly report, branch/date filters, semicolon CSV, and stock valuation | /laporan type/date/branch controls, Tampilkan, Unduh CSV; /laporan/export | R1, U reports/report-refund tests | PASS |
| F13 — barcode camera/image scan, typed fallback, branch-aware lookup, and shell-free receipts | /sparepart and /penjualan/tambah scanners; scan API; sale/service print routes | W2, W4, T1, R2 | PARTIAL |
| F14 — complete migration of records/text/snapshots, anomaly reporting, and target-schema parity | migration/inspection/reconcile CLIs and file-backed schema; no UI destination | U migration/restore/parity tests; production reconciliation is outside this audit | PARTIAL |

## Required audit categories

| Category | Exact route/control | Evidence | Status |
|---|---|---|---|
| Navigation/menu destinations and role visibility | AppShell nav groups, mobile Buka navigasi, user menu, cashier omission of Cabang/Users, workspace links | W1, W4, W5, T4; W1/W4/W5 cover workspace/menu roles and T4 clicks every visible operation nav destination at all four widths | PASS |
| Every create/edit/detail/delete/complete/payment/refill action | Master sheets, transaction add/detail/list actions, service completion, payment form, refill, returns, cash actions | W2/W3 cover every master action; T1 covers transaction create/edit/detail/delete/complete/payment/refill/return/cash actions and every automatic-cash source; T2/T3 add failure, empty-line, duplicate, discount, DP, history, and focus paths; T4 reopens/cancels each rendered route action at all widths; T5 covers payment delete failure/retry | PASS |
| Form fields, native validation, retained values, pending/double-submit behavior | Required/numeric controls, failed sparepart retention, empty sale-line retention, delayed POST disabled state | W2/T2 cover validation, retained values, scanner fallback, and pending submits; T1/T3 cover sales/DP/discount/service/payment fields; T4 fills every field on all seven add forms at all four widths and checks line add/remove and native filter controls | PASS |
| Filters, paging, clear/reset, branch persistence, browser back/refresh | Master and operation filters, page links, dashboard/report branch/date controls, reload and back | W1 uses every master filter/reset and requires page 2 for every master kind not capped below page size; W5 checks back navigation; T2 covers operation reload; T4 requires every operation filter/reset and page 2 at all four widths; R1/R3 cover report/dashboard branch persistence and refresh | PASS |
| Lookup failure and cross-branch denial | Sparepart/scan APIs, unknown typed code, cashier/technician foreign requests, foreign report request | W4, R1, T2 | PASS |
| Scanner camera denial, image upload, and typed fallback | Barcode dialogs on /sparepart and /penjualan/tambah; denied getUserMedia, image upload, manual code; physical camera gate is EXTERNAL | W2, T2 | PARTIAL |
| Line-item add/remove and empty-line rules | /penjualan/tambah line-item-add, line-item-remove, zero-line submit | T1, T2 | PASS |
| Confirmation/dialog cancel, failure, and focus return | Master/operation AlertDialogs, referenced delete failure, payment cancellation/focus/pending, cash cancellation, Escape/focus | W2/W3 cover master and referenced-delete failure dialogs; T1/T2 cover operation cancel/Escape/focus/pending paths; T5 induces a real payment delete idempotency failure in the browser, verifies AlertDialog error and retry state, then succeeds | PASS |
| Receivable history and payment edit/delete | /piutang detail sheet, Riwayat pembayaran popup, payment save/delete | T1, T2 | PASS |
| Sale/service print routes | /penjualan/cetak/[id], /service/cetak/[id], navigation-free print shell and print media; physical printer gate is EXTERNAL | R2, T1 | PARTIAL |
| Report daily/monthly/branch/CSV paths | /laporan and /laporan/export, report type/date/branch controls, CSV content | R1 | PASS |
| Unsupported browsers and physical devices | Real camera, printer, and browser matrix beyond local Playwright Chromium | No repository evidence is claimed | EXTERNAL |

## Complete application route inventory

The following is the route inventory from app/. Shared layout, loading, and error
boundaries are exercised implicitly by their destinations and are not separate
clickable destinations.

| Route | UI/control or boundary | Evidence | Status |
|---|---|---|---|
| / | Auth-aware entry redirect | W5, U auth-route | PASS |
| /login | Username/password form and invalid error | W5, U auth tests | PASS |
| /logout | Session termination used by AppShell | W5, U auth-route | PASS |
| /health | Health JSON boundary | L1 | PASS |
| /dashboard | KPI/operations dashboard and branch refresh control | R1, R3 | PASS |
| /laporan | Report filters, summary, CSV link | R1 | PASS |
| /laporan/export | Authenticated semicolon CSV response | R1 | PASS |
| /cabang | Branch CRUD/search/activation; shared pagination control is covered by the multi-page master fixture | W1-W3, W5 | PASS |
| /users | User CRUD/search/activation/assignment; shared pagination control is covered by the multi-page master fixture | W1-W5 | PASS |
| /pelanggan | Customer CRUD/search/paging/branch filter | W1-W3, W5 | PASS |
| /sparepart | Sparepart CRUD/search/branch filter/scanner; shared pagination control is covered by the multi-page master fixture | W1-W5 | PASS |
| /jasa | Global jasa CRUD/search; shared pagination control is covered by the multi-page master fixture | W1, W3, W5 | PASS |
| /wallet | Wallet CRUD/search/refill; shared pagination control is covered by the multi-page master fixture | W1, W3, W4, T1, W5 | PASS |
| /penjualan | Sales filters/reset, required page 2, detail/delete/print link, and add navigation | T1, T2, T4 | PASS |
| /penjualan/tambah | Sale customer/items/payment form and scanner fallback | T1, T2, T3, T4 | PASS |
| /penjualan/detail/[id] | Sale detail endpoint/drawer data | T1, L1 | PASS |
| /service | Service filters/reset, required page 2, detail/edit/complete/delete/print | T1, T4 | PASS |
| /service/tambah | Service intake/edit form | T1, T4 | PASS |
| /service/detail/[id] | Service detail endpoint/drawer data | T1, R2 | PASS |
| /topup | Top-up filters/reset, required page 2, detail/edit/delete | T1, T4 | PASS |
| /topup/tambah | Top-up create/edit form | T1, T4 | PASS |
| /topup/detail/[id] | Top-up detail endpoint/drawer data | T1 | PASS |
| /retur | Return filters/reset, required page 2, detail/delete | T1, T4 | PASS |
| /retur/tambah | Customer/supplier return form | T1, T4 | PASS |
| /retur/detail/[id] | Return detail endpoint/drawer data | T1 | PASS |
| /piutang | Receivable filters/reset, required page 2, detail/delete/payment | T1, T2, T4 | PASS |
| /piutang/tambah | Itemless receivable form | T1, T2, T4 | PASS |
| /piutang/detail/[id] | Receivable detail endpoint/drawer data | T1, T2 | PASS |
| /piutang/history/[id] | Payment history response | T2 | PASS |
| /kas-masuk | Manual/automatic cash-in filters/reset, required page 2, source/deletability actions | T1, T4 | PASS |
| /kas-masuk/tambah | Manual cash-in form | T1, T4 | PASS |
| /kas-keluar | Manual/automatic cash-out filters/reset, required page 2, source/deletability actions | T1, T2, T4 | PASS |
| /kas-keluar/tambah | Manual cash-out form | T2, T4 | PASS |
| /jurnal-kas | Cash journal (item, debit, kredit, running saldo) with branch/date filters; admin-only | T1, U cash-journal tests | PASS |
| /penjualan/cetak/[id] | Shell-free sale receipt in print media; physical printer gate is EXTERNAL | R2 | PARTIAL |
| /service/cetak/[id] | Shell-free service receipt in print media; physical printer gate is EXTERNAL | R2 | PARTIAL |

## Supporting API routes

| API route | Consuming control | Evidence | Status |
|---|---|---|---|
| /api/auth/[...nextauth] | Login/session/logout | W5, U | PASS |
| /api/jasa | Jasa lookup in service form | T1, U | PASS |
| /api/pelanggan/[cabang_id] | Customer lookup in operational forms | T1, W4, U | PASS |
| /api/sparepart/[cabang_id] | Sparepart lookup in line-item forms | T1, W4, U | PASS |
| /api/scan-sparepart/[cabang_id]/[code] | Barcode typed/manual lookup | W2, W4, T2 | PASS |
| /api/wallet/[cabang_id] | Wallet lookup in top-up form | T1, W4, U | PASS |
| /api/penjualan/detail/[id] | Sale detail/receipt data | T1, L1 | PASS |
| /api/service/detail/[id] | Service detail/receipt data | T1, R2 | PASS |
| /api/topup/detail/[id] | Top-up detail data | T1 | PASS |
| /api/retur/detail/[id] | Return detail data | T1 | PASS |
| /api/piutang/detail/[id] | Receivable detail/payment data | T1, T2 | PASS |
| /api/piutang/history/[id] | Payment history popup | T2 | PASS |

## Static control audit

The final scan searched app, components, the changed audit specs, and
docs/DESIGN.md for placeholder href="#" links, TODO/FIXME markers, and
browser-native alert/confirm/prompt calls. It was clean; the only excluded
existing console output is the intentional local p95 metric in
e2e/release.spec.ts. Payment deletion now uses the existing accessible
AlertDialog contract: Cancel first, destructive action second, pending
protection, failure feedback, retry, and focus return.
