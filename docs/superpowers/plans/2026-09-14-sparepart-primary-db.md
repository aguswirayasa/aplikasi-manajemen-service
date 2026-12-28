# Sparepart Primary Database Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `executing-plans` or `subagent-driven-development` to implement task-by-task. Track steps with checkboxes. A single worker can execute these dependent tasks in order. Implementation has not started.

**Goal:** Run the app from `D:/project/aplikasi-manajemen-service/database/sparepart.db` with every existing business record accessible through the appropriate authenticated app views.

**Architecture:** Seal the original legacy source, resolve evidenced incompatibilities on a separate working copy, reuse existing conversion/reconciliation tools, validate the app against converted data, then promote the accepted candidate to the requested primary path. Retain original backups and rollback evidence.

**Tech Stack:** Existing Next.js 16.3.4, TypeScript, Prisma 7.10.0, better-sqlite3, NextAuth, Vitest and Playwright; Node 24.11.x. No new dependency planned.

**Spec:** [Verified findings and row inventory](2026-09-14-sparepart-db-findings.md), [schema evidence](2026-09-14-sparepart-schema-audit.json), [data evidence](2026-09-14-sparepart-data-audit.json).

## Global constraints

- Keep business logic out of React components. Prefer server-side data access. Reuse existing abstractions before creating new ones.
- Do not introduce dependencies unless necessary. Do not silently change public APIs. Preserve existing behavior unless requested otherwise. Avoid speculative abstractions. Prefer small, reviewable changes.
- Run typecheck, relevant tests, lint, and inspect changes; report anything unverified.
- Before app code changes, read relevant installed Next.js guides in `node_modules/next/dist/docs/`. Follow project Context7 instructions for library-specific work.
- Never reset, seed, run db push/migrate dev, or apply conversion SQL on the original. Do not delete/merge existing records, reset hashes, activate inactive users, or guess financial associations.
- Every original ID survives. Preserve stock, balances, line items, hashes and monetary values. Record each necessary correction and recovered parent separately with exact before/after values and evidence.
- Run PowerShell commands from the project root using `npm.cmd`/`npx.cmd`. Keep DB URLs absolute during conversion/cutover. Do not print credentials or commit production databases/customer-row evidence.
- Current checkout has no `.git`; record that limitation and compare saved file fingerprints rather than initializing Git.

## Task order

| Task | Deliverable | Depends on |
|---|---|---|
| 1 | Sealed snapshot and concrete resolution ledger | None |
| 2 | Prepared source and reviewed conversion policy | 1 |
| 3 | Reconciliation compatible with Prisma history | 1; can proceed while data decisions are pending |
| 4 | Fully converted, baselined, reconciled candidate | 2, 3 |
| 5 | Complete app access and persistence evidence | 4 |
| 6 | Primary-path cutover and restore evidence | 5 |

Prepare code/tests while decisions are pending. Request only unresolved data facts after presenting exact affected IDs and proposed treatment; do not invent a resolution to pass an import gate.

## Task 1: Seal and inventory the source

**Files:** Read `.env` database setting, `lib/server/db-url.ts`, `scripts/restore-check.ts`, and audit artifacts. Create private local `database/cutover/<run-id>/` backups/evidence; use a new run ID on every attempt.

**Consumes:** `database/sparepart.db`. **Produces:** Sealed `source.db`, original IDs/counts and schema, source hash, file fingerprints, and `resolutions.json` with exact before/after values, evidence, rationale, and decision status.

- [ ] Identify running legacy/Next.js writers and their effective DB paths without printing secrets. Confirm the supplied file remains authoritative; root `sparepart.db` is empty.
- [ ] Define `$runDir` as the absolute new run-directory path. Use the installed better-sqlite3 online backup API to create `source.db`; refuse existing destinations. Include committed WAL state. The original has known foreign-key violations, so do not expect the strict `db:restore-check` to pass for this initial legacy backup. Compare snapshot schema/IDs/counts and the same known violations instead.
- [ ] Record source/snapshot identities, SHA-256, sidecars, migration checksums and relevant code/config fingerprints. Seal the snapshot against subsequent writes. Run:

```powershell
npm.cmd run db:inspect -- --source "$runDir/source.db"
if ($LASTEXITCODE -ne 0) { throw 'Source inspection failed' }
```

- [ ] Inventory every original primary key across the sixteen business tables, original timestamps, stock/balances and branch totals. Compare password hashes internally without outputting them.
- [ ] Populate the resolution ledger for the two missing parents, technician branch, nine code-collision groups, cash IDs 214/215, and all fifty cash-out IDs. Refresh IDs/counts if the source changed.

**Acceptance:** Snapshot matches a consistent source state, all original IDs are enumerated, anomalies are explicit, and original/configuration files remain unchanged.

## Task 2: Prepare a source copy and conversion policy

**Files:** Create `scripts/prepare-legacy.ts` and `tests/prepare-legacy.test.ts`; local `resolutions.json`, `prepared-source.db`, `policy.json`. Reuse existing SQLite and filesystem libraries.

**Consumes:** Sealed source and reviewed ledger. **Produces:** Separate legacy-format prepared source, exact approved differences, and policy matching `MigrationPolicy` in `lib/server/migration.ts`.

- [ ] Implement one script: `prepare-legacy.ts --source <sealed> --target <new-copy> --resolutions <reviewed-json>`. Reject the operational path, same-file/hard-link aliases, existing destinations/sidecars, unreviewed entries, unknown tables/columns and wrong before-values. Apply only allowlisted parameterized changes transactionally on a new copy. Check integrity and foreign keys before publishing. No general migration framework.
- [ ] Add one focused synthetic regression test: source hash unchanged, no source ID removed, only listed fields changed, recovered parent additions explicit; wrong before-values/unreviewed resolutions fail without publishing. Reuse the fixture style in `tests/migration.test.ts`.
- [ ] Recover real missing `sparepart.id=4` and `jasa_service.id=9` from backup/evidence. The identical FastAPI copy does not resolve them. If facts are unavailable, present a concrete historical-record treatment for owner decision before implementing it; do not invent active inventory or discard orphan lines. Broader archival-schema changes require an updated plan and acceptance coverage.
- [ ] Review unique operational codes for all nine collision groups. Keep all 71 original part IDs and stock; preserve original codes in the ledger. Present exact new codes for review; never merge parts or silently generate suffixes.
- [ ] Resolve technician 2's evidenced branch while preserving inactive state, role and password hash. Its login must remain denied; the administrator must still see its record and historical attribution.
- [ ] Establish the meaning of cash IDs 214/215. Keep both amounts/rows; only evidence-backed source/reference corrections or manual classification are permitted. If both genuinely require service links, deliberately revise domain support and this plan instead of weakening uniqueness or bypassing validation.
- [ ] Classify all cash-out rows individually using `{ sourceId, origin, targetId? }`, where origin is manual, return, wallet_refill or wallet_adjustment. Verify parent IDs and branch. Keep descriptions/amounts unchanged; text labels alone are not reliable parent matches.
- [ ] Trace timestamp writers under `app_fastapi/models/` and `app_fastapi/routers/`. Establish per-field source timezone separately from display/business timezone. UTC defaults are evidence, not proof for route-written values. Retain original microsecond strings in sealed evidence where runtime conversion reduces precision.
- [ ] Write policy version 1, money `{ scale: 100, rounding: "half-up", allowRounding: false }`, every reviewed cash-out mapping, and `timestamps.fields` entries for all twelve keys below. Use mode `utc` and each established source timezone to produce ISO timestamps; use `preserve` only if actual Prisma reads and date filters prove compatible. No fractional-rupiah values currently require money rounding.

```text
cabang.created_at
user.created_at
pelanggan.created_at
sparepart.created_at
jasa_service.created_at
penjualan.tanggal
pembayaran_piutang.tanggal
service.tanggal
kas_masuk.tanggal
kas_keluar.tanggal
retur.tanggal
top_up.tanggal
```

- [ ] Compare every source ID/column to the prepared copy; fail on any difference not in the ledger. Preserve original monetary values, hashes and line quantities. Track recovered parent additions separately. A second preparation attempt with an existing target must refuse overwrite.
- [ ] Run `npm.cmd test -- tests/prepare-legacy.test.ts tests/migration.test.ts`. Inspector output without policy will still report cash-out mappings missing; Task 4 conversion is the policy-aware gate. All other blockers must be resolved first.

**Acceptance:** No lost rows; all changes/additions explained; complete policy; no unresolved historical facts affecting conversion.

## Task 3: Reconcile valid Prisma migration history

**Files:** Modify `lib/server/migration.ts` and `tests/migration.test.ts`; later document commands in `docs/operations/runbook.md`. Keep existing migration SQL unchanged.

**Consumes:** Current migration chain. **Produces:** Strict reconciliation before/after valid Prisma baselining.

- [ ] Trace callers of `tableNames`, `schemaFingerprint`, `assertFreshSchema`, and `assertTargetIntegrity`. Extend existing `cliFixture()`/`conversionPolicy()` tests: convert a valid fixture, register all five already-applied migrations, assert reconciliation succeeds. Current checks fail after the metadata table is added.
- [ ] Exclude only `_prisma_migrations` and its own indexes from business-schema comparisons. Still reject arbitrary extra/missing app objects. Validate recorded migration names, checksums and completed status separately whenever history is present; absence is permitted only before baselining.
- [ ] Keep negative coverage: missing integrity trigger, extra app table, altered money, and incorrect/incomplete migration history fail. Preserve no-overwrite and protected-operational-path guards.
- [ ] Use Prisma CLI to register history, not manually fabricated metadata rows. Run `npm.cmd test -- tests/migration.test.ts`, `npm.cmd run typecheck`, and `npm.cmd run lint`.

**Acceptance:** A converted synthetic fixture passes after correct baselining; schema/data corruption still fails. Original/dev databases are untouched.

## Task 4: Convert and baseline the real candidate

**Files:** Reuse `scripts/{convert-legacy,reconcile}.ts`, `prisma7.config.ts`, `prisma/schema.prisma`. Local candidate and reconciliation reports.

**Consumes:** Prepared source, reviewed policy, metadata-compatible reconciler. **Produces:** Full-current-schema candidate with correct history and complete original-to-target provenance.

- [ ] Choose a new `$runDir/candidate.db`. Run and record exit codes:

```powershell
npm.cmd run db:convert -- --source "$runDir/prepared-source.db" --target "$runDir/candidate.db" --policy "$runDir/policy.json"
if ($LASTEXITCODE -ne 0) { throw 'Conversion failed' }
npm.cmd run db:reconcile -- --source "$runDir/prepared-source.db" --target "$runDir/candidate.db" --policy "$runDir/policy.json"
if ($LASTEXITCODE -ne 0) { throw 'Reconciliation failed' }
```

- [ ] Verify three stages: original-to-prepared differences match only the ledger; prepared-to-candidate matches exact money/timestamp conversion; all original IDs remain. Compare every money field plus branch/day totals. Source Rp 250,000 must become integer 25000000 and still display Rp 250,000.
- [ ] After verifying the candidate already contains the full schema, register only already-applied SQL. Keep the URL override scoped and restore it afterward:

```powershell
$previousDatabaseUrl = $env:DATABASE_URL
try {
  $env:DATABASE_URL = 'file:' + ([IO.Path]::GetFullPath("$runDir/candidate.db").Replace('\', '/'))
  $applied = @('0_legacy', '20260910000000_target_integrity', '20260911000000_master_integrity', '20260911203209_after_hours', '20260912100000_domain_integrity')
  foreach ($migration in $applied) {
    npx.cmd prisma migrate resolve --config prisma7.config.ts --applied $migration
    if ($LASTEXITCODE -ne 0) { throw "Could not register $migration" }
  }
  npx.cmd prisma migrate status --config prisma7.config.ts
  if ($LASTEXITCODE -ne 0) { throw 'History check failed' }
  npx.cmd prisma migrate deploy --config prisma7.config.ts
  if ($LASTEXITCODE -ne 0) { throw 'Deploy verification failed' }
} finally {
  $env:DATABASE_URL = $previousDatabaseUrl
}
```

- [ ] Expect no pending migrations on deploy; compare business data before/after to prove money was not scaled twice. Refresh the list if the migration chain changed. Never mark unapplied SQL as applied or blindly repeat the entire loop after partial failure.
- [ ] Reconcile after baselining. Require 18 app tables plus valid metadata, latest columns, all expected indexes/triggers, integrity OK, and zero FK violations. Read every model, including BigInt/date fields, through the production Prisma adapter.
- [ ] Keep this candidate pristine. Test app writes only on a separate SQLite-backup copy because current conversion reconciliation expects empty sequence/replay tables.

**Acceptance:** All original records accounted for in a current-schema candidate; original/prepared sources unchanged; correct migration history and no-op deployment verified.

## Task 5: Verify every record through the app

**Files:** Create `scripts/verify-primary-data.ts`, `e2e/primary-db.spec.ts`, `playwright.primary.config.ts`. Reuse existing read functions and Playwright startup conventions. Change `lib/server/master.ts`, `lib/server/queries/operations.ts`, `lib/server/reports.ts` or their consumers only for demonstrated compatibility defects.

**Consumes:** Pristine candidate, original ID inventory and resolution ledger. **Produces:** Acceptance report with expected/seen/missing IDs, amounts/date checks and browser evidence without sensitive row dumps.

- [ ] Build and start against a dedicated backup copy of the candidate. The primary-data Playwright config needs its own startup/port without the fixture-seeding server in `e2e/serve.mjs`. No seed or cleanup may touch the candidate/primary.
- [ ] Implement `verify-primary-data.ts --source <sealed> --prepared <prepared> --target <acceptance-copy> --resolutions <ledger> --policy <policy>`. Use actual server read functions and authorized actor contracts; enumerate all pages (page size 10), every transaction detail and line ID. Compare privately; report counts/missing IDs only. Never lower expectations after failures.
- [ ] Use a compact ID-coverage check per surface:

```ts
import assert from "node:assert/strict";
function assertAllIds(expected: number[], seen: number[]) {
  assert.equal(seen.length, new Set(seen).size, "Duplicate pagination result");
  assert.deepEqual([...seen].sort((a, b) => a - b), [...expected].sort((a, b) => a - b));
}
```

- [ ] Verify active administrator login with unchanged hash through user-controlled sign-in. Never log passwords. Test credentials on the disposable copy can automate routes but do not prove real login. Confirm inactive technician remains denied login and visible to admin.
- [ ] Verify these surfaces; browser tests exercise controls, and read enumeration accounts for every ID:

| Surfaces | Required proof |
|---|---|
| /cabang, /users | Branch and both users; status/role/branch preserved |
| /pelanggan | Expected empty list; transaction-stored customer names remain visible on transactions |
| /sparepart, /jasa, /wallet, selectors and scan | All original master IDs, stock/prices/balances, reviewed codes and recovered parents |
| /penjualan and /penjualan/detail/{id} | All 14 sales and 13 lines with amounts/relationships |
| /service and /service/detail/{id} | All 87 services, 42 part lines, 73 jasa lines, repaired services 2 and 3 |
| /topup and /topup/detail/{id} | All 259 top-ups and wallet links |
| /retur and /retur/detail/{id} | Existing return and reference/amount |
| /piutang and detail/history | Both kasbon sales assessed under actual balance rules; zero original installment rows |
| /kas-masuk, /kas-keluar | All 382/50 cash IDs; both 214/215 retained and reviewed |
| /laporan, /laporan/export | Historical range, branch totals, exact amounts and CSV parity |
| /penjualan/cetak/{id}, /service/cetak/{id} | Every original receipt with complete historical items |
| /dashboard | Correct current-day semantics; history checked through historical lists/reports |

- [ ] Test pagination/search/filters and actual minimum/maximum history dates, initially April-July 2026. Check midnight boundaries, precision and sorting; imported dates and new app dates must work together.
- [ ] On the disposable copy only, exercise sale, service completion, top-up, installment, return and manual cash operations with isolated inputs. Check stock/balances/links/replay. Generate a receipt for an existing historical date to exercise `allocateNota()` historical maximum; no pre-filled sequence workaround.
- [ ] Restart against the same copy; writes persist and every original ID survives. Source/candidate/dev databases remain unchanged.
- [ ] Run `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test`, `npm.cmd run build`, `npm.cmd run test:e2e`, and `npx.cmd playwright test --config playwright.primary.config.ts`. Ordinary E2E proves regressions; dedicated checks prove this dataset.

**Acceptance:** No missing original IDs, unexplained rows, broken details/receipts, money/date drift or authorization regression. Real login and restart proof pass. Pending gates are not passes.

## Task 6: Promote and verify the primary path

**Files:** Modify `.env` database setting, `auth.env.example`, `README.md`, `docs/operations/runbook.md`. Keep secrets unchanged. Reuse `lib/server/db-url.ts` and `prisma7.config.ts` unless a demonstrated path defect requires a fix.

**Consumes:** Accepted candidate/build and final frozen source. **Produces:** App on the requested primary path with restart, preservation and restore evidence.

- [ ] Stop and verify all legacy/Next.js writers. Take a final consistent source snapshot. If hash/inventory differs from rehearsal, repeat preparation/conversion/acceptance for the final data.
- [ ] Back up `.env` and the exact original database into the run directory; verify identities. Keep dev.db intact. Close connections before promotion; handle WAL through consistent backup/checkpoint, not a main-file-only move.
- [ ] Verify absolute file-operation paths stay within the project/run directory. Promote the validated pristine candidate through a same-volume incoming file to `D:/project/aplikasi-manajemen-service/database/sparepart.db`, retaining the original at a distinct verified backup path. Use native PowerShell operations, refuse unexpected existing destinations, and verify promoted data/schema against the candidate. Keep the converter's protected-path guard.
- [ ] Set the database setting and align the actual runtime environment and Prisma CLI:

```dotenv
DATABASE_URL="file:D:/project/aplikasi-manajemen-service/database/sparepart.db"
```

- [ ] Check inherited DATABASE_URL overrides. Keep auth secrets/origin settings unchanged. Set APP_TIMEZONE only to the reviewed business timezone. Update setup docs to distinguish this primary file from dev.db and empty root sparepart.db.
- [ ] Restart the verified production build with `npm.cmd start` in the correct host configuration. A restart is required because development caches the Prisma singleton. Privately query `PRAGMA database_list` through the app's actual Prisma connection and assert the canonical path equals the requested file; do not expose paths through public health output.
- [ ] Verify real login, all original IDs, historical list/detail/report/CSV/receipt access and inactive-user rules on the final running app. Use read-only acceptance checks here; existing `db:reconcile` intentionally refuses the protected primary path and requires empty operation tables. Verify current schema and migration status with the final URL.
- [ ] With an explicitly approved disposable non-financial record or first real transaction, prove an app write lands in the primary file and survives restart while dev.db stays unchanged. Do not fabricate financial production transactions merely for testing.
- [ ] Verify final backup/restore at new destinations, then start an isolated app against the restored copy and prove authenticated historical reads:

```powershell
npm.cmd run db:restore-check -- --source 'D:/project/aplikasi-manajemen-service/database/sparepart.db' --backup "$runDir/primary-backup.db" --target "$runDir/primary-restored.db"
if ($LASTEXITCODE -ne 0) { throw 'Restore check failed' }
```

- [ ] Record all final gates, backup identity, elapsed restore time and actual before/after file changes. If Git remains unavailable, compare Task 1 fingerprints and report that limitation.

**Acceptance:** The final runtime path is proven, every original record remains accessible, authorized writes survive restart, and backup/restore succeeds. The Definition of Done below is fully evidenced.

**Rollback:** Before accepted writes, stop the new app and restore the original file/configuration from verified backups; reopen legacy writers only on legacy-format data. After any accepted write, freeze writers and preserve a fresh primary backup; repair forward or reconcile new writes before rollback. Never overwrite accepted transactions with an old snapshot or point the legacy app at the converted schema.

## Definition of Done

- [ ] The running app and Prisma CLI use **`D:/project/aplikasi-manajemen-service/database/sparepart.db`**; no app writer uses dev.db.
- [ ] The primary file contains the converted existing dataset, complete current schema and correct migration history; integrity passes and foreign-key violations are zero.
- [ ] Every original ID across all sixteen tables survives; field changes are exact conversion or reviewed resolutions. Approved recovered records are accounted for separately.
- [ ] All original data is accessible through its appropriate app lists, details, receipts, reports and exports, across every page and historical date range. Originally empty tables remain correctly empty unless legitimate later writes add records.
- [ ] Original active administrator login works without password reset; inactive accounts stay inactive and role/branch access remains enforced.
- [ ] Stock, wallets, money, dates, historical lines and report/export totals match reviewed source evidence. No history was silently merged, dropped or reclassified.
- [ ] New accepted writes reach the primary file and survive restart; former dev.db is unchanged.
- [ ] A final-primary backup restores and the restored app reads its historical data.
- [ ] Typecheck, lint, regression tests, build and dedicated actual-data app checks pass. Any required unverified gate means implementation is not done.
- [ ] Source/config backups, resolution ledger, conversion/reconciliation reports, ID-access coverage, path/restart/restore evidence and rollback procedure are retained.

## Planning verification record

Inspection and planning completed without converting data or changing DATABASE_URL. Typecheck passed. Existing migration/authentication/restore tests: **69 passed**. Lint exited 0 with one existing unused-variable warning in `app_fastapi/static/js/app.js:137`. Full tests/build/E2E and real-data login/cutover/restore checks are implementation gates, not claimed complete here. No Git metadata is present, so a tracked diff could not be inspected.
