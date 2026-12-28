# Sparepart database compatibility audit

Inspected 2026-09-14. Planning only; no database conversion or app configuration change was performed.

**The schemas are different.** The supplied legacy data needs conversion and specific data resolutions before the app can use it. The full worker plan is [here](2026-09-14-sparepart-primary-db.md).

## Database identity

`.env` sets `DATABASE_URL="file:./dev.db"`; `lib/server/db.ts` loads it and `lib/server/db-url.ts` resolves relative paths from the working directory. An already-running server's effective environment was not inspected.

| File | App tables | Business rows | Finding |
|---|---:|---:|---|
| `dev.db` | 18 | 5 | Seed/master data; four recorded migrations |
| `database/sparepart.db` | 16 | 1,045 | User-supplied authoritative source |
| `sparepart.db` | 16 | 0 | Empty legacy DB; do not select this file |
| `app_fastapi/sparepart.db` | 16 | 1,045 | Byte-identical to the supplied source |

Counts exclude SQLite internals and Prisma history. All four passed `integrity_check`. Both populated legacy copies have two foreign-key violations. No WAL/SHM sidecars were present at inspection.

## Row inventory

| Table | dev.db | Source | App surface |
|---|---:|---:|---|
| cabang | 1 | 1 | /cabang |
| user | 1 | 2 | /users and login |
| pelanggan | 0 | 0 | /pelanggan |
| sparepart | 1 | 71 | /sparepart and lookup |
| jasa_service | 1 | 46 | /jasa |
| wallet | 1 | 4 | /wallet |
| penjualan | 0 | 14 | /penjualan, details, receipts |
| penjualan_item | 0 | 13 | Sale details and receipts |
| pembayaran_piutang | 0 | 0 | /piutang history |
| service | 0 | 87 | /service, details, receipts |
| service_sparepart | 0 | 42 | Service details |
| service_jasa | 0 | 73 | Service details |
| kas_masuk | 0 | 382 | /kas-masuk, reports |
| kas_keluar | 0 | 50 | /kas-keluar, reports |
| retur | 0 | 1 | /retur, details |
| top_up | 0 | 259 | /topup, details |
| nota_sequence | 0 | absent | New receipt support |
| mutation_request | 0 | absent | New replay support |

Refresh this inventory for final cutover. Every original ID must survive; approved recovered parent records are counted separately.

## Schema evidence

[Full schema comparison](2026-09-14-sparepart-schema-audit.json) includes columns, defaults, nullability, keys, indexes, DDL, triggers, hashes, and migration history. [Data evidence](2026-09-14-sparepart-data-audit.json) contains aggregate distributions and blocker IDs, without password hashes or customer rows.

## Material schema differences

- Money across 13 tables changes from `FLOAT` rupiah to `BIGINT` hundredths of rupiah. Source price `sparepart.id=1.harga_jual=250000.0` must become `25000000` and still display Rp 250,000.
- Missing normalized columns: `cabang.nama_normalized`, `sparepart.kode_normalized`, `wallet.nama_normalized`; target uniqueness is stricter.
- Missing `user.auth_version`, `penjualan.initial_payment`, both operation-support tables, and typed cash links.
- Cash-in needs `origin`, `sale_id`, `service_id`, `top_up_id`, `payment_id`, `wallet_id`; cash-out needs `origin`, `return_id`, `wallet_id`.
- Nullability/defaults, foreign-key actions, indexes, triggers, and some VARCHAR/TEXT declarations differ.
- **dev.db is also behind the code:** missing migration `20260912100000_domain_integrity`, including `kas_masuk.wallet_id` and `mutation_request.result_json`. Do not use it as the schema template.

An in-memory replay of all current migration SQL produced 18 app tables and 31 triggers. Target this chain and `prisma/schema.prisma`: `0_legacy`, `20260910000000_target_integrity`, `20260911000000_master_integrity`, `20260911203209_after_hours`, `20260912100000_domain_integrity`.

## Actual blockers

The inspector reported 63 blocker entries. Fifty are missing cash-out policy mappings, not proof of corrupt cash rows.

| Issue | Exact evidence | Required treatment |
|---|---|---|
| Missing part | service_sparepart.id=3, service_id=2, missing sparepart.id=4 | Recover real parent evidence; retain historical line and prices |
| Missing jasa | service_jasa.id=2, service_id=3, missing jasa_service.id=9 | Recover real parent evidence; retain historical line and price |
| Branchless technician | user.id=2, cabang_id=NULL, aktif=0 | Resolve branch; preserve inactive state, role, and hash |
| Duplicate codes | 9 groups containing 26 part records in branch 1 | Review unique codes; keep all part IDs and stock quantities |
| Duplicate service cash link | kas_masuk IDs 214/215 both reference service 53; each Rp 900,000, matching service total | Establish both rows' meaning; retain both rows/amounts, no silent deduplication |
| Cash-out mapping | All 50 kas_keluar IDs | Explicit manual/return/wallet_refill/wallet_adjustment classification and verified parent IDs |

Duplicate normalized code -> IDs: a3s -> 47,65; batrai -> 43,49,63; c11 -> 67,68; kamera -> 41,42; lcd -> 44,48; lcd android -> 31,46,50,52,55,59,60,62; lcd iphone -> 57,58; lcd samsung -> 28,32,33; papan cas -> 51,61.

No fractional-rupiah values were found. Both user hashes use supported Werkzeug scrypt. All 87 services are completed; 14 completed sales include two kasbon records. Sales/service/top-up history covers April-July 2026, so current-day dashboard totals do not establish whether history is accessible.

Timestamp strings have no timezone and contain microseconds. Inspector label `local` describes text format, not a proven timezone. Legacy model defaults use `datetime.utcnow`; trace route-written values per field. The app's report/receipt timezone defaults to Asia/Makassar. Establish source timezone, runtime storage compatibility, business-day boundaries, and precision preservation before conversion.

## Reusable tools and gaps

Reuse `scripts/{inspect-legacy,convert-legacy,reconcile,restore-check}.ts` and `lib/server/{migration,legacy,money}.ts`.

1. Conversion currently rejects these anomalies. The policy supports money, timestamps and cash-out mappings; it does not repair source records or override ambiguous cash-in links. The inspector CLI has no policy argument; conversion/reconciliation are policy-aware.
2. The converter copies main-file bytes. Supply a sealed SQLite online-backup snapshot, not a live database with WAL state.
3. Conversion applies SQL without creating Prisma migration history. `assertTargetIntegrity()` expects exactly 18 tables, and `schemaFingerprint()` includes non-SQLite metadata. Registering `_prisma_migrations` therefore needs a narrow reconciliation fix. Never replay monetary SQL on converted values.
4. Conversion/reconciliation reject `database/sparepart.db` as a target. Keep the guard; validate at a new staging path and promote separately.
5. Reconciliation requires empty sequence/replay tables. Run it before test writes; use separate preservation checks once operations begin.
6. `/health` only reads a branch ID. It cannot prove all data/models work.
7. `e2e/serve.mjs` seeds its own DB and overrides DATABASE_URL. Ordinary E2E results do not prove the supplied data works; add a dedicated acceptance harness.

## Planning verification

- Read-only SQLite inspection and existing legacy inspector completed; all four main-file hashes were unchanged immediately after inspection.
- Typecheck passed. Targeted migration/authentication/restore tests: **69 passed**.
- Lint passed with one existing warning: unused `errorMessage`, `app_fastapi/static/js/app.js:137`.
- No conversion, source repair, seed, configuration switch, build, or real-data browser check was performed.
- No Git repository metadata exists here; tracked `git diff` is unavailable.
- Use `npm.cmd`: bare `npm` resolved to `C:/Windows/system32/npm` and yielded no useful output.

Current documentation was fetched with Context7; installed Prisma 7.10.0 CLI help confirms `--config` and `--applied`. References: [SQLite timestamps](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/sqlite), [recording already-applied migrations](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/patching-and-hotfixing).
