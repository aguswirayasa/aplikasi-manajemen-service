# M6 local rehearsal evidence — 2026-09-13

Status: **LOCAL PASS / PRODUCTION GATES OPEN**

This record covers the current Windows development machine and disposable file-backed SQLite fixtures. It does not approve production cutover.

## Locked stack

- Node engine: 24.11.x
- Next.js: 16.3.4
- React: 19.2.8
- Prisma/client/SQLite adapter: 7.10.0
- next-auth: 4.24.15
- Package manager: npm 11.6.1

## Evidence

| Check | Result |
|---|---|
| npm run typecheck | PASS |
| npm run lint | PASS with 0 errors and one pre-existing warning in app_fastapi/static/js/app.js:137 |
| npm test | PASS — 21 files, 161 tests |
| npm run test:e2e | PASS — 20 production-mode Chrome tests in 6.5 minutes |
| npm run build | PASS — Next.js 16.3.4 production build |
| npm run release:check | PASS — lint (0 errors, one known legacy warning), typecheck, 161 tests, fresh production build, then 20 production-mode E2E tests |
| Report/CSV fixture parity | PASS for exact target formulas, two branches, inclusive Asia/Makassar day boundary, manual debt, in-progress service, top-up, cash, and current stock |
| Online backup/restore | PASS — committed-WAL data, integrity, foreign keys, schema, row counts, logical row/value digest, matching backup/restore checksum, and overwrite refusal |
| Ten authenticated clients | PASS — read p95 732.8 ms against 1,500 ms; write p95 1,059.3 ms against 2,000 ms |
| Dashboard/report viewport checks | PASS at 390, 768, 1366, and 1440 px with no page overflow |
| CSV | PASS — UI aggregate agreement, UTF-8 BOM, semicolon format, and formula-text neutralization |
| Receipt print media | PASS for sale and service at 390 and 1440 px without workspace shell |
| Offline installed assets | PASS with non-local HTTP(S) requests blocked |

## Task 9A local production-sized restore/restart rehearsal — 2026-09-14

This is a verified local, disposable SQLite rehearsal. It does not represent an actual production database, host, volume, backup age, RPO/RTO, or cutover.

| Check | Result |
|---|---|
| Restored fixture precondition | PASS — exactly 100,000 additional `penjualan_item` rows on the dedicated old/dormant sale; the restored target retained the exact count and expected table total |
| Restore integrity and equality | PASS — the real `scripts/restore-check.ts` CLI proved source/backup/target integrity, foreign-key checks, schema, row counts, and logical value digest; backup and restored-target checksums matched |
| Restore timing | PASS — `E2E_RESTORE_ELAPSED_MS=1803` |
| Production restart sequence | PASS — first `/health` succeeded; the live production-mode child accepted the IPC close request, closed its HTTP and Next.js resources, and exited with code 0 within ten seconds (`E2E_RESTORE_FIRST_STOP=clean`); the same restored target started in a new child process and second `/health` succeeded before HTTPS proxy exposure; `E2E_RESTORE_RESTART_ELAPSED_MS=1207` |
| Visible E2E precondition | PASS — the existing `/health` assertion checks the harness-only `x-e2e-restore-line-count: 100000` response header; no production endpoint was added |
| Fresh build and full E2E | PASS — final `npm.cmd run release:check`; 20 production-mode Chrome tests passed in 6.5 minutes; ten-client read p95 was 732.8 ms (target <=1,500 ms) |
| Static validation | PASS — `npm.cmd run typecheck`; `npm.cmd run lint` with 0 errors and one pre-existing warning in `app_fastapi/static/js/app.js:137` |

The harness emitted only machine-readable counts, statuses, and timings; it did not print hashes, credentials, row contents, or disposable absolute paths. Source, backup, restored database, SQLite sidecars, and TLS files remain under the existing disposable temp directory and are cleaned up after the run.

Screenshots: .superpowers/sdd/plan/m5-m6-screenshots/ (12 files).

## Open M5 environmental gates

- Only locally installed Chrome was exercised; the supported production browser list is not supplied.
- Camera denial, image upload, and manual fallback are automated; a real supported camera was not physically tested.
- Print media is automated; the actual thermal printer and paper output were not tested.
- Generated screenshots passed automated visibility/overflow assertions. Direct model image inspection was blocked by the Windows sandbox ACL failure.

## Task 9B local HTTP concurrency/replay gate — 2026-09-14

These checks ran against the production-mode Next.js process and disposable restored file-backed SQLite target. They do not represent an actual deployment host or production database.

| Scenario | Result |
|---|---|
| Ten authenticated concurrent writes | PASS — ten independent browser contexts created exactly one debt each; every persisted DTO was total `100000.00`, paid `25000.00`, remaining `75000.00`, with ten distinct IDs and `PJ-` receipts and one `sale` cash-in of `25000.00` per receipt; measured `LOCAL_TEN_CLIENT_WRITE_P95_MS=1059.3` (target <=2,000 ms) |
| Last-item stock race | PASS — two authenticated sale submits each requested all three `BAT-A51` units; exactly one sale persisted with one item at quantity 3, total/paid `255000.00`, remaining `0.00`, one linked `sale` cash-in of `255000.00`, and the sparepart lookup reported stock `0`; deletion restored stock `3` |
| Last-wallet balance race | PASS — two authenticated top-up submits each consumed the seeded DANA balance `500000.00`; exactly one top-up persisted with nominal/cost/selling price `500000.00`, one linked cash-in of `500000.00`, and the wallet lookup reported `0.00`; deletion restored `500000.00` |
| Simultaneous payments | PASS — two authenticated installment payments raced for a `100000.00` remaining balance; payment history contained exactly one `100000.00` effect, paid/remaining were `100000.00`/`0.00`, the sale receipt stayed unique, and one linked `piutang` cash-in existed |
| Simultaneous completion | PASS — two authenticated clients completed the same in-progress repair; the repair ended `selesai` with exact total `50000.00` and exactly one linked `service` cash-in of `50000.00` |
| Response-loss replay | PASS — an existing `/piutang` server-action POST was allowed to commit then its response was aborted; the captured request body (including the same operation key) was replayed through `page.request` and returned `200`; one debt persisted with total/paid/remaining `100000.00`/`25000.00`/`75000.00`, no duplicate payment rows, one unique receipt, and one linked `sale` cash-in |

Final command: `npm.cmd run release:check` — lint and typecheck passed, 161 unit/integration tests passed, the production build passed, then all 20 E2E tests passed in 6.5 minutes; read p95 `732.8` ms and write p95 `1059.3` ms. The run also proved the restore preconditions and clean-stop/restart sequence (`E2E_RESTORE_FIRST_STOP=clean`). No production endpoint, dependency, test-only hook, credential, path, or hash output was added.

## Open M6 production gates

- Authoritative/current production database is not confirmed.
- Real legacy timezone and approved currency/date conversion policy are not recorded.
- Existing rehearsal anomalies still require operator-approved resolutions: two foreign-key violations, one branchless technician, nine normalized sparepart collision groups, ambiguous historical cash links, and unmapped legacy cash-out rows.
- A sanitized 100,000-line fixture is now covered by the local Task 9A rehearsal; an actual production-sized database and deployment host remain unavailable.
- Task 9B ten-client write contention, last-item/last-wallet races, simultaneous payments and repair completion, response-loss replay, and p95 read/write latency now pass through local production-mode HTTP/browser paths; the actual deployment host/OS/SQLite driver remains unverified and local evidence does not replace that gate.
- Task 9A proves a disposable local file-backed stop/start and HTTPS-proxy sequence only; persistent-volume restart, timed application start on the actual host, RPO/RTO, backup retention, monitoring, and off-host retention remain unverified.
- Data owner, deployment operator, backup location, rollback authority, and go-live approver are not identified.
- Final freeze, conversion, reconciliation, cutover, and one-business-day close have not occurred.

No host-specific container or service definition was created because the target host/OS is unknown. Choosing one would be fabricated release evidence.

## Approval

- Data owner: OPEN
- Deployment operator: OPEN
- Go-live approval: OPEN
- Final rollback point: OPEN
