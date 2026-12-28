# M3-M4 backend report

Date: 2026-09-12
Scope: domain mutations, integrity schema, generated Prisma client, and file-backed SQLite tests.

## Implemented

- Added durable mutation handling and safe domain errors in lib/server/operations.ts, including canonical payload hashing, first-write operation claims, durable JSON results, replay/conflict handling, and bounded SQLite busy/locked retries.
- Added stock and wallet conditional updates in lib/server/stock.ts, receipt allocation in lib/server/nota.ts, and typed linked/manual cash handling in lib/server/cash.ts.
- Added stable mutation exports:
  - sales.ts: SaleInput, ManualDebtInput, createSale, deleteSale, createManualDebt
  - repairs.ts: RepairInput, saveRepair, completeRepair, deleteRepair
  - topups.ts: TopUpInput, createTopUp, editTopUp, deleteTopUp, refillWallet, correctWallet
  - returns.ts: ReturnInput, createReturn, deleteReturn
  - receivables.ts: PaymentInput, DebtEditInput, savePayment, deletePayment, editDebt
  - cash.ts: CashDirection, ManualCashInput, createManualCash, deleteManualCash
- Added the forward migration prisma/migrations/20260912100000_domain_integrity/migration.sql. It adds kas_masuk.wallet_id, mutation_request.result_json, the wallet cash-in relation/index, and restores erased integrity checks and the three-branch trigger across the full sorted chain. Signed top-up margin remains valid.
- Updated prisma/schema.prisma and regenerated generated/prisma.
- Restored and minimally updated lib/server/migration.ts so conversion and fresh-schema checks apply all sorted migrations after target_integrity, while preserving legacy normalization/link ordering.
- Added tests/domain-test-helper.ts, tests/domain-worker.ts, and real on-disk SQLite suites for sales, repairs, top-ups, and finance.

## Verification

| Command | Result |
| --- | --- |
| npm.cmd test -- tests/sales.test.ts tests/repairs.test.ts tests/topups.test.ts tests/finance.test.ts | 4 files, 16 tests passed |
| npm.cmd test -- tests/migration.test.ts | 1 file, 45 tests passed |
| npx.cmd prisma validate --schema=prisma\schema.prisma | Passed |
| npx.cmd prisma generate --schema=prisma\schema.prisma | Passed |
| npm.cmd run typecheck | Passed |
| npm.cmd run lint | Exit 0; one pre-existing warning in app_fastapi/static/js/app.js:137 |

The domain suites exercise the F05 and F07 stored hundredths values, duplicate-line aggregation, rollback after a later stock failure, durable replay and changed-payload conflict, receipt sequence retention, completion cash idempotency, signed top-up margin, exact installment cash links, return over-quantity/cross-branch checks, failed cancellation rollback, automatic-cash deletion protection, and independent child processes racing for the last stock/wallet/debt unit.

No production database (database/sparepart.db) was changed. Full repository build, E2E, and the complete unfiltered test suite were not run in this backend pass.
